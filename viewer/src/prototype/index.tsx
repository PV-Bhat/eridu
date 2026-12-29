/**
 * Project Eridu · Real Research City Observatory (/prototype).
 * Inspired directly by Cities: Skylines (PT City) & Caesar III:
 *   - Calm dark slate-charcoal panels with crisp cyan / emerald / amber semantic accents
 *   - Left Info-Views rail + contextual top-left Legend/Metric cards (Policy Density ramp, Signals, Trade pie+filters, Awake/Sleep)
 *   - District Detail + Tabbed Policies Drawer (Building-Mix pie, L1..L4 segmented level bars, active green policy rows, Single-Policy Circuit)
 *   - Settlement Information Popover + Cities: Skylines Statistics History Modal (real observer/aggregates/daily_summary.json)
 *   - Paused simulation border & day-bar accent, floating clickable District Nameplates, Agent Search Jump, and Free Camera toggle
 */

import { defaults, readLayers } from "./score-columns";
import {workerChannel} from "./worker-channel";
import {
  LayerSheet,
  SouthDockLayout,
  SouthLegendDrawer,
  selectLensWithLegend,
  closeLegendKeepFilter,
  setFilterEnabled,
  type LayerControls,
  type LegendFilterState,
} from "./layer-sheet";
import { ExpandingDock } from "./ui/expanding-dock";
import { ExplorerHub } from "./ui/explorer-hub";
import { publishSafeArea } from "./ui/safe-area";
import type { RosterGallery as RosterGalleryType } from "./cards/roster-gallery";
import { FocusedPlayerCard } from "./cards/player-card";
import { WatchRoom, ResumeEpisode, type OpenCityRunOptions } from "./platform/home-door";
import { CuriosityCards, type CuriosityQuest } from "./ui/curiosity-cards";
import { ScreenSwitcher, StudioRoom } from "./platform/screen-switcher";
import { isRouted, screenHref } from "../site/routes";
import { lazy, Suspense } from "preact/compat";
import { DEFAULT_EPISODE, getEpisodeById, type EpisodeManifestEntry } from "./platform/episode-registry";
import { OpenEriduWordmark } from "./platform/brand-logos";
import type { FindingBinding } from "./research/findings-catalog";
import type { ResearchReturn, ResearchRoute } from "./research/research-screen";
import { VERSION, heroRun, loadPlatformDay } from "./platform/platform-manifest";
import { inCity, platformOf, platformUrl, safeReturnPath, screenFromSearch, seatInFrame, useEpisodeRoom, usePlatformSeoSync, useRoomKeys, useSharedBeat, type Screen } from "./platform/screens";
import type { KeyboardShortcutsModal as KeyboardShortcutsModalType } from "./a11y/keyboard-shortcuts-modal";
import { buildShareLinkUrl, parseShareLinkUrl } from "./share-link";
import {
  EastScopeBar,
  EastTab,
  enterAgentsEastState,
  leaveAgentsEastState,
  pickCitizensAgentEastState,
  selectAgentEastState,
  type EastScopeAgentInfo,
  type EastSheetState,
} from "./ui/east-scope";
import { OutcomeMarker, PolicyInspectorTab } from "./policy/policy-inspector-tab";
import { describePolicy, sentenceCasePolicyTitle } from "./policy/policy-sentence";
import "./policy/policy-inspector.css";
import { renderInkLegendSampleSvg } from "./stage/ink-legend";
import type { ConversationRail as ConversationRailType } from "./ui/conversation-rail";
import type { StageFlowToggles as StageFlowTogglesType } from "./ui/stage-flow-toggles";
import {
  DEFAULT_STAGE_FLOW_CONFIG,
  StageFlowFlag,
  type CurtainPresentedCallback,
  type LensStats,
  type ScoreScaleInfo,
  type StageFlowConfig,
} from "./types";
import {
  DEFAULT_CUSTOM_FILTER,
  applyCustomFilterPreset,
  fromStoryboardCustomFilter,
  customFilterToLayers,
  customFilterToSignalFilter,
  describeCustomFilterSummary,
  type CustomFilterConfig,
} from "./ui/custom-filter-model";
import type { CustomFilterPanel as CustomFilterPanelType } from "./ui/custom-filter";
import type { CurtainOverlay as CurtainOverlayType, CurtainOverlayHandle } from "./ui/curtain-overlay";
function clampCurtainRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return 0.5;
  return ratio <= 0 ? 0 : ratio >= 1 ? 1 : ratio;
}
import { SIGNAL_CHANNEL_SPECS } from "./trade-pipelines";
import type { ActiveTitleCard } from "./storyboard";
import type { CinemaBrandOverlayState, CinemaRuntimeBridge, EriduCinemaApi } from "./cinema-api";
import type { CinemaBrandOverlay as CinemaBrandOverlayType } from "./cinema-brand-overlay";
import { arrivalTrack, beginGameArrival, beginRunSwitch, cancelGameArrival, isArriving, finishArrival, onArrivalComplete, onArrivalReveal, type ArrivalTrack } from "../arrival";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { GOOD_COLOR } from "../good-colors";
import { agentName } from "../names";
import {
  fmtStat,
  formatRunDisplay,
  resolveModelBrand,
  type ModelLabId,
  type ModelMarkerShape,
} from "./brand";
import {
  ATMOSPHERE_PRESET_IDS,
  BUILDING_LEVEL_MILESTONES,
  BUILDING_ROLES,
  CART_LEVEL_MILESTONES,
  CLASSIC_MAXED_CITY_ID,
  CLASSIC_MAXED_CITY_NAME,
  COMMODITY_HEX,
  DEFAULT_ARCHITECTURAL_STYLE,
  DEFAULT_ATMOSPHERE_PRESET,
  DEFAULT_OBSERVATORY_STATE,
  DEFAULT_ROAD_APPEARANCE,
  IMPERIAL_MONUMENTS_SHOWCASE_ID,
  MAX_BUILDING_LEVEL,
  MAX_CART_LEVEL,
  ROAD_APPEARANCES,
  ROLE_ZONE,
  type AfterlifeLoadResult,
  type AfterlifeRegime,
  type AfterlifeSeries,
  type AgentActionLogItem,
  type AgentBoardPost,
  type AgentChatMessage,
  type AgentDistrictData,
  type ArchitecturalStyleId,
  type AtmospherePreset,
  type BuildingRole,
  type CartTrip,
  type CrossStyleStack,
  type InfoView,
  type MachineEraVisualState,
  type ObservatoryState,
  type ObservatoryTelemetry,
  type PolicyMetric,
  type PolicyRecord,
  type ProjectedLabel,
  type ResearchDayFrame,
  type RoadAppearanceId,
  type RoleAggregate,
  type RoleZone,
  type RunOption,
  type SelectedBuilding,
  type SignalEdgeKind,
  type SpeechBubbleAnchor,
  type TimelineMilestone,
  type ZoomTier,
} from "./types";
import {
  FAST_START_PACKS,
  resolveFastEntry,
  clearAfterlifeCache,
  clearResearchDayCache,
  getGameCacheStats,
  isCommunitySourceId,
  isCorpusOnlyRun,
  isResearchDayCached,
  listAvailableRuns,
  loadResearchDay,
  prewarmInitialRunFromSearch,
  loadRunAfterlife,
  loadRunAfterlifeResult,
  warmPlaybackDay, type DayRequest,
  refreshLiveRunState,
  refreshRunsCatalog,
  resolveInitialSource,
  resolvePublicUrl,
  RunLoadError,
} from "./run-adapter";
// Cold Dawn: start initial day fetch at shell eval ONLY for direct world opens (never Hub or Research!).
if (typeof window !== "undefined") {
  try {
    if (screenFromSearch(location.search) === "explore" && detectInitialExplorerMode(location.search) === "world") {
      prewarmInitialRunFromSearch();
    }
  } catch {
    /* ignore */
  }
}
import { buildAgentIdentityMap, getAgentColorIdentity, type AgentColorIdentity } from "./agent-palette";
import type { CivilizationHub as CivilizationHubType, HubSection } from "./civilization-hub";
import type {
  LiveActivityDock as LiveActivityDockType,
  NewRunStudio as NewRunStudioType,
  ActiveCityForkTemplate,
  LiveCatalogRunSummary,
  RunnerCapabilities,
  RunnerJobInfo,
} from "./run-studio";
import type { AgentWakeTracePanel as AgentWakeTracePanelType } from "./wake-trace";
import type { StoryWalkthroughCard as StoryWalkthroughCardType, StoryWalkthroughContext } from "./story-walkthrough";
import type { StudioCardMeta, StudioCardRivalGap } from "./studio-card";
import type { FindingsModalHelpers } from "./findings-modal";
// Sprint 8 Phase 0 · extracted modules (lazy-loaded on demand to cut cold Explore JS parse cost).
import type { CityCraftPanel as CityCraftPanelType } from "./studio/city-craft-panel";
import { type AfterlifeLoadState, type CharacterCardTab, cleanPolicyActions, commodityColor, deriveArchetypeFromRoles, formatCompact, formatDeliveryLabel, formatRegimeBadge, formatValidationReason, hasValidAfterlifeTelemetry, humanizeIdentifier, humanizePolicyName, type MaybeValidatedSeries, type ObservatoryModalTab, type PieSlice, pluralize, resolveMachineDayDisplay, rollupPieSlices, type SelectedCartStatus, type TimelineDayPoint, ZONE_META, type ZoneSummary } from "./hud-model";
import { createLazyModal } from "./ui/kit/lazy-modal";
import type { ScoresModal as ScoresModalType } from "./ui/economy/economy-page";
import type { ShipmentInspectorHost as ShipmentInspectorHostType } from "./ui/shipment/shipment-inspector";
import type { BuildingInspectorCard as BuildingInspectorCardType } from "./ui/inspector/building-inspector";
import type { AgentInspectorDrawer as AgentInspectorDrawerType, EastFolioTab } from "./ui/inspector/agent-inspector";
import { PreviewBanner, type FolioPage } from "./ui/kit";
import type { AchievementsPage as AchievementsPageType } from "./ui/achievements/achievements-page";
import { resolveRecordedCityTier, resolveUnlockedWonders, resolveWonderReachedDay } from "./ui/achievements/milestones";
import { AgentsRosterSidebar } from "./ui/agents-roster-sidebar";
import type { ObservabilityLensPanel as ObservabilityLensPanelType } from "./observability/observability-lens-panel";
import type { ChronicleCategory, ChronicleDetailLevel, ChronicleEventItem, ChronicleFeed as ChronicleFeedType } from "./ui/chronicle-feed";
import { GOOD_ORDER, type GoodId } from "./assets/icons";
function cleanGovernorLabel(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw.replace(/\s*\(Agent-\d+\)\s*/gi, " ").trim();
}
const RosterGallery = createLazyModal<Parameters<typeof RosterGalleryType>[0]>(
  () => import("./cards/roster-gallery").then((m) => m.RosterGallery),
  "Roster",
);
const KeyboardShortcutsModal = createLazyModal<Parameters<typeof KeyboardShortcutsModalType>[0]>(
  () => import("./a11y/keyboard-shortcuts-modal").then((m) => m.KeyboardShortcutsModal),
  "Shortcuts",
);
const CityCraftPanel = createLazyModal<Parameters<typeof CityCraftPanelType>[0]>(
  () => import("./studio/city-craft-panel").then((m) => m.CityCraftPanel),
  "City Craft",
);
const ScoresModal = createLazyModal<Parameters<typeof ScoresModalType>[0]>(
  () => import("./ui/economy/economy-page").then((m) => m.ScoresModal),
  "Economy",
);
const ShipmentInspectorHost = createLazyModal<Parameters<typeof ShipmentInspectorHostType>[0]>(
  () => import("./ui/shipment/shipment-inspector").then((m) => m.ShipmentInspectorHost),
  "Shipment",
);
const BuildingInspectorCard = createLazyModal<Parameters<typeof BuildingInspectorCardType>[0]>(
  () => import("./ui/inspector/building-inspector").then((m) => m.BuildingInspectorCard),
  "Building",
);
const AgentInspectorDrawer = createLazyModal<Parameters<typeof AgentInspectorDrawerType>[0]>(
  () => import("./ui/inspector/agent-inspector").then((m) => m.AgentInspectorDrawer),
  "Agent Inspector",
);
const AchievementsPage = createLazyModal<Parameters<typeof AchievementsPageType>[0]>(
  () => import("./ui/achievements/achievements-page").then((m) => m.AchievementsPage),
  "Achievements",
);
const ObservabilityLensPanel = createLazyModal<Parameters<typeof ObservabilityLensPanelType>[0]>(
  () => import("./observability/observability-lens-panel").then((m) => m.ObservabilityLensPanel),
  "Lens Panel",
);
const ChronicleFeed = createLazyModal<Parameters<typeof ChronicleFeedType>[0]>(
  () => import("./ui/chronicle-feed").then((m) => m.ChronicleFeed),
  "Chronicle",
);
export { type AfterlifeLoadState, aggregateCityEconomy, buildingMixFromRoles, type CharacterCardTab, type CityEconomySummary, cleanPolicyActions, commodityColor, computeGiniAndTopShare, deriveArchetypeFromRoles, formatCompact, formatDeliveryLabel, formatRegimeBadge, formatValidationReason, type GoodsAmount, hasValidAfterlifeTelemetry, humanizeIdentifier, humanizePolicyName, type LeaderboardSortKey, type MachineDayDisplay, niceDayTicks, type ObservatoryModalTab, type PieSlice, pluralize, policiesRelatedToRole, rankAgentsByMetric, type RankedAgentRow, resolveMachineDayDisplay, rollupPieSlices, type RunHistoryData, type SelectedCartStatus, type StatSeries, type TimelineDayPoint, trajectoryDayFromRatio, trendLogTransform, wealthCompositionOf, type WealthCompositionSlice, type ZoneSummary } from "./hud-model";


const prefetchCitizensHub = () => {
  void Promise.all([import("./civilization-hub"), import("./civilization-hub.css")]);
};
const loadResearchScreen = () => import("./research/research-screen");
const LazyResearchScreen = lazy(() => loadResearchScreen().then((m) => ({ default: m.ResearchScreen })));
const LazyResearchExplorerView = lazy(() =>
  import("../site/research/research-explorer").then((m) => ({ default: m.ResearchExplorerView })),
);

import { detectInitialExplorerMode } from "../explorer-route";

/** The Hub and the Research Explorer cover the city of Explore. A covered city must not play or write the address. */
export function cityIsCovered(screen: Screen, mode: ReturnType<typeof detectInitialExplorerMode>): boolean {
  return screen === "explore" && mode !== "world";
}

const RunSelectorFunnel = lazy(() => import("./ui/run-selector-modal").then(m=>({default:m.RunSelectorFunnelImpl})));
const TutorialMode = lazy(() => import("./tutorial/tutorial-mode"));

const CivilizationHubWithWake = createLazyModal<
  Parameters<typeof CivilizationHubType>[0] & {
    runBase?: string;
    privateMode?: boolean;
    onJumpDay?: (day: number) => void;
    onFollowIn3D?: (seat: string) => void;
    followingSeat?: string | null;
    prevFrame?: ResearchDayFrame | null;
    onPreviewFocusSeat?: (seat: string) => void;
    onCausalFilter3D?: (slice: { seat: string; kind: "wake" | "policies" | "carts" | "outcome" } | null) => void;
    activeCausalSlice?: { seat: string; kind: "wake" | "policies" | "carts" | "outcome" } | null;
  }
>(
  () =>
    Promise.all([import("./civilization-hub"), import("./civilization-hub.css")]).then(
      ([m]) => m.CivilizationHub as unknown as (props: Parameters<typeof CivilizationHubType>[0]) => ReturnType<typeof CivilizationHubType>,
    ),
  "Citizens",
);

const NewRunStudio = createLazyModal<Parameters<typeof NewRunStudioType>[0]>(
  () => import("./run-studio").then((m) => m.NewRunStudio),
  "New Run Studio",
);

const LiveActivityDock = createLazyModal<Parameters<typeof LiveActivityDockType>[0]>(
  () => import("./run-studio").then((m) => m.LiveActivityDock),
  "Live Activity",
);

const AgentWakeTracePanel = createLazyModal<Parameters<typeof AgentWakeTracePanelType>[0]>(
  () => import("./wake-trace").then((m) => m.AgentWakeTracePanel),
  "Wake Trace",
);

const StoryWalkthroughCard = createLazyModal<Parameters<typeof StoryWalkthroughCardType>[0]>(
  () => import("./story-walkthrough").then((m) => m.StoryWalkthroughCard),
  "Story Walkthrough",
);

const CustomFilterPanel = createLazyModal<Parameters<typeof CustomFilterPanelType>[0]>(
  () => import("./ui/custom-filter").then((m) => m.CustomFilterPanel),
  "Custom Filter",
);

const CinemaBrandOverlay = createLazyModal<Parameters<typeof CinemaBrandOverlayType>[0]>(
  () => import("./cinema-brand-overlay").then((m) => m.CinemaBrandOverlay),
  "Brand",
);

import type { LiveGameBridge } from "./live/live-game-overlay";
const LazyLiveGameOverlay = lazy(() =>
  import("./live/live-game-overlay").then((m) => ({ default: m.LiveGameOverlay })),
);

const STORY_BEAT_IDS = [
  "agents-policies",
  "division-of-labor",
  "agents-removed",
  "compare-models",
] as const;

const STATIC_FALLBACK_CAPABILITIES: RunnerCapabilities = {
  localRunner: false,
  privateMode: false,
  pythonAvailable: false,
  activeLiveRuns: 0,
  maxSeats: 20,
  presets: ["castle", "machines", "full"],
};

let runStudioModulePromise: Promise<typeof import("./run-studio")> | null = null;
function loadRunStudioModule() {
  if (!runStudioModulePromise) runStudioModulePromise = import("./run-studio");
  return runStudioModulePromise;
}

import {

  ClassicTempleIcon,
  ThemeIcon,
  getLiveRunMeta,
  findSiblingBranch,
  type StrategicGapStory,
} from "./run-funnel";
import { Button, Separator, TabsList, TabsTrigger } from "./ui/primitives";
import { deriveCanonicalCitizenRole, formatArchivalTitle } from "./ui/citizen-metrics";
import { deriveFollowTelemetry, FollowTelemetryCard } from "./ui/follow-telemetry";
import { formatAgentMentions, formatCastleLevelTag, resolveAct2TransitionBeats, resolveRecordedCastleLevel } from "./ui/monument-provenance"; import "./ui/monument-provenance.css";
import { ProclamationScrolls } from "./ui/proclamation-scrolls"; import type { PickedLivingEntity } from "./walker-dialogue"; import { getAmbientSfxVolume, setAmbientSfxVolume, setClickSfxMuted } from "./audio/click-sfx";
import { coastalAmbienceSfx } from "./ambient-city-sfx";
import { deriveBeats, deriveMachineBeats, extractRunStoryBeats, summarizeSeek, type StoryBeat } from "./story-beats";
import {
  createDirectorState,
  getYieldRemainingSec,
  step as stepDirector,
  type DirectorMode,
  type DirectorShot,
  type DirectorState,
} from "./director";
import { resolveSoundscapeAtmosphere, soundscape } from "./soundscape";

import {
  BottomTimelineDeck,
  formatGapRatio,
  resolveDeckContinuation,
  RIVAL_ALL_LABS_ID,
  selectTopDistinctLabRivals,
  SHOWCASE_CAMERA_BOOKMARKS,
  type RivalComparisonRun,
  type ShowcaseCameraPreset,
} from "./timeline-deck";
import type {
  DirectShotOptions,
  FlourishKind,
  MountedObservatoryScene,
  ObservatoryCallbacks,
  ProjectedOverlayArcCallout,
} from "./scene";
import "./prototype.css";
import "./ui/inspector/inspector-frame.css";
import type { CityStudy as CityStudyType, JourneyButton as JourneyButtonType } from "./city-study";
const CityStudy = createLazyModal<Parameters<typeof CityStudyType>[0]>(
  () => Promise.all([import("./city-study"), import("./city-study.css")]).then(([m]) => m.CityStudy),
  "City Study",
);
const JourneyButton = createLazyModal<Parameters<typeof JourneyButtonType>[0]>(
  () => Promise.all([import("./city-study"), import("./city-study.css")]).then(([m]) => m.JourneyButton),
  "Journey",
);
import type { DisplaySettings as DisplaySettingsType } from "./display-settings";
const DisplaySettings = createLazyModal<Parameters<typeof DisplaySettingsType>[0]>(
  () => Promise.all([import("./display-settings"), import("./civilization-hub.css")]).then(([m]) => m.DisplaySettings),
  "Display Settings",
);
const ConversationRail = createLazyModal<Parameters<typeof ConversationRailType>[0]>(
  () => import("./ui/conversation-rail").then((m) => m.ConversationRail),
  "Conversations",
);
const StageFlowToggles = createLazyModal<Parameters<typeof StageFlowTogglesType>[0]>(
  () => import("./ui/stage-flow-toggles").then((m) => m.StageFlowToggles),
  "Stage Flows",
);
const CurtainOverlay = createLazyModal<Parameters<typeof CurtainOverlayType>[0]>(
  () => import("./ui/curtain-overlay").then((m) => m.CurtainOverlay),
  "Curtain Split",
);
import { restoreDisplay, storeDisplay } from "./graphics";

/** Pure deterministic broadcast title card overlay for 4K Storyboard renders (zero CSS transitions; zero blur; opacity driven by f(t)). */
function CinemaTitleLayer({ cards }: { cards: readonly ActiveTitleCard[] }) {
  if (!cards.length) return null;
  return (
    <div
      class="eridu-cinema-title-layer"
      aria-live="off"
      style="position:fixed;inset:0;pointer-events:none;z-index:72;"
    >
      {cards.map((card) => {
        const pos = card.position ?? (card.style === "ceremony" ? "center" : "lower_third");
        const styleKind = card.style ?? "editorial";
        const alpha = Math.max(0, Math.min(1, card.opacity01)).toFixed(4);
        const scrimStyle =
          pos === "center"
            ? "left:0;right:0;top:50%;transform:translateY(-50%);padding:48px 64px;background:linear-gradient(to bottom,rgba(10,11,15,0) 0%,rgba(10,11,15,0.35) 26%,rgba(10,11,15,0.38) 74%,rgba(10,11,15,0) 100%);display:flex;justify-content:center;"
            : pos === "top_left"
              ? "left:0;right:0;top:0;padding:44px 56px 56px;background:linear-gradient(to bottom,rgba(10,11,15,0.36) 0%,rgba(10,11,15,0.20) 58%,rgba(10,11,15,0) 100%);"
              : "left:0;right:0;bottom:0;padding:64px 64px 56px;background:linear-gradient(to top,rgba(10,11,15,0.38) 0%,rgba(10,11,15,0.22) 60%,rgba(10,11,15,0) 100%);";
        const boxStyle =
          styleKind === "ceremony"
            ? "text-align:center;max-width:920px;padding:18px 28px;background:transparent;color:#fbf6ec;text-shadow:0 1px 2px rgba(0,0,0,0.92),0 2px 16px rgba(0,0,0,0.62);"
            : styleKind === "minimal"
              ? "display:inline-block;text-align:left;max-width:740px;padding:14px 22px;background:rgba(16,14,12,0.76);border-left:4px solid #d4a64a;border-radius:4px;color:#faf5ea;text-shadow:0 1px 2px rgba(0,0,0,0.88);"
              : "display:inline-block;text-align:left;max-width:860px;padding:20px 28px;background:rgba(16,14,12,0.82);border:1px solid rgba(212,166,74,0.48);border-left:4px solid #d4a64a;border-radius:6px;color:#fbf6ec;text-shadow:0 1px 2px rgba(0,0,0,0.9);";
        return (
          <div
            key={card.id}
            data-cinema-title-card={card.id}
            style={`position:absolute;${scrimStyle}opacity:${alpha};`}
          >
            <div style={boxStyle}>
              {card.kicker && (
                <div style="font:600 13px/1.25 var(--font-sans,system-ui);letter-spacing:0.18em;text-transform:uppercase;color:#e8c474;margin-bottom:8px;">
                  {card.kicker}
                </div>
              )}
              <div
                style={
                  styleKind === "ceremony"
                    ? "font:500 50px/1.14 var(--font-serif,Newsreader,serif);letter-spacing:0.03em;"
                    : styleKind === "minimal"
                      ? "font:600 44px/1.16 var(--font-serif,Newsreader,serif);"
                      : "font:500 46px/1.15 var(--font-serif,Newsreader,serif);"
                }
              >
                {card.heading}
              </div>
              {card.subheading && (
                <div style="font:500 20px/1.42 var(--font-sans,system-ui);color:rgba(251,246,236,0.92);margin-top:8px;">
                  {card.subheading}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}


const INFO_VIEWS: readonly { id: InfoView; label: string; short: string; key: string }[] = [
  { id: "city", label: "City", short: "City", key: "1" },
  { id: "agents", label: "Agents", short: "Agents", key: "2" },
  { id: "policies", label: "Policies", short: "Policies", key: "3" },
  { id: "signals", label: "Signals", short: "Signals", key: "4" },
  { id: "trade", label: "Trade & Carts", short: "Trade", key: "5" },
  { id: "awake", label: "Sleep", short: "Sleep", key: "6" },
  { id: "score", label: "Score", short: "Score", key: "7" },
  { id: "custom", label: "Custom", short: "Custom", key: "8" },
];

export type SignalFilterMode = ObservatoryState["signalFilter"];
export type TradeProducerGood = ObservatoryState["tradeProducerGood"];
export type SocialFeedFilter = "all" | "posts" | "chat" | "today";

const SIGNAL_FILTER_OPTIONS: readonly { id: SignalFilterMode; label: string }[] = [
  { id: "all", label: "All Sensing" },
  { id: "direct", label: "Direct" },
  { id: "market", label: "Market & Orders" },
];

// High-contrast antique burnished gold for Coin trade routes & legend swatches:
// WCAG vs dark #181412 = 3.91 (>=3.5), WCAG vs light #efe7db = 3.81 (>=3.0), min pairwise CIE ΔE2000 = 23.03 (>=20.0)!
COMMODITY_HEX.coin = 0x986c16;

/** Strict Open Eridu logarithmic Score -> Max Building Height ceiling (`10k -> 14m`, `1M -> 54m`, `1B -> 181.5m`, `5B+ -> 260m`). */
export function maxHeightForCityScore(score: number): number {
  if (!Number.isFinite(score) || score <= 10_000) return 14.0;
  const x = Math.log10(Math.max(10_000, score)) - 4.0;
  return Math.round(Math.min(260.0, 14.0 + 11.0 * x + 4.5 * x * x) * 10) / 10;
}

/** Safe Web Audio synthesized Sumer-Steampunk brass bell & soft pneumatic steam micro-feedback (zero external audio files). */
let sharedAudioCtx: AudioContext | null = null;
function playSteampunkFeedback(
  enabled: boolean | undefined,
  kind: "style" | "level" | "apex" | "road",
  levelHint = 5,
): void {
  if (!enabled || typeof window === "undefined") return;
  try {
    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    if (!sharedAudioCtx) sharedAudioCtx = new AudioCtor();
    const ctx = sharedAudioCtx;
    if (ctx.state === "suspended") void ctx.resume();
    const now = ctx.currentTime;

    const ringBrass = (freq: number, delay: number, dur: number, peakGain: number) => {
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gain = ctx.createGain();
      osc1.type = "triangle";
      osc2.type = "sine";
      osc1.frequency.setValueAtTime(freq, now + delay);
      osc2.frequency.setValueAtTime(freq * 2.756, now + delay); // bronze bell harmonic
      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + delay + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
      osc1.connect(gain);
      osc2.connect(gain);
      gain.connect(ctx.destination);
      osc1.start(now + delay);
      osc2.start(now + delay);
      osc1.stop(now + delay + dur + 0.02);
      osc2.stop(now + delay + dur + 0.02);
    };

    const puffSteam = (delay: number, dur: number, peakGain: number) => {
      const sampleCount = Math.max(256, Math.floor(ctx.sampleRate * dur));
      const buf = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < sampleCount; i++) data[i] = (Math.random() * 2 - 1) * 0.65;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.setValueAtTime(1650, now + delay);
      filter.Q.setValueAtTime(1.4, now + delay);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.linearRampToValueAtTime(peakGain, now + delay + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now + delay);
      src.stop(now + delay + dur + 0.02);
    };

    if (kind === "apex") {
      ringBrass(440, 0, 0.34, 0.055);
      ringBrass(659.25, 0.085, 0.42, 0.06);
      puffSteam(0.02, 0.16, 0.025);
    } else if (kind === "level") {
      const clamped = Math.max(1, Math.min(10, Math.round(levelHint)));
      const baseFreq = 310 + (clamped - 1) * 34;
      ringBrass(baseFreq, 0, 0.24, 0.048);
      if (clamped >= 5) puffSteam(0.015, 0.12, 0.024);
    } else if (kind === "road") {
      ringBrass(246.94, 0, 0.15, 0.036);
    } else {
      ringBrass(392, 0, 0.28, 0.05);
      puffSteam(0.01, 0.11, 0.018);
    }
  } catch {
    /* Web Audio unavailable in headless/restricted environment */
  }
}

export function parseArchitecturalStyleParam(raw: string | null | undefined): ArchitecturalStyleId | null {
  const s = (raw ?? "").trim().toLowerCase();
  if (s === "bastion_fort" || s === "rotunda_arcade" || s === "samarra_spiral" || s === "aqueduct_conservatory") {
    return s;
  }
  return null;
}

export function parseRoadAppearanceParam(raw: string | null | undefined): RoadAppearanceId | null {
  const r = (raw ?? "").trim().toLowerCase();
  if (r === "auto" || r === "earth_cobble" || r === "travertine_avenue" || r === "basalt_bastion" || r === "lapis_tramway") {
    return r;
  }
  return null;
}

export function parseLevelPreviewParam(raw: string | null | undefined): number | null {
  if (raw == null || raw.trim() === "") return null;
  const n = Number(raw.trim());
  if (!Number.isFinite(n)) return null;
  return Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(n)));
}

export function inferStyleFromSourceId(sourceId: string | null | undefined): ArchitecturalStyleId | null {
  const clean = (sourceId ?? "").trim().toLowerCase();
  const m = /(?:^|[:/])max-(bastion_fort|rotunda_arcade|samarra_spiral|aqueduct_conservatory)$/.exec(clean);
  return m ? (m[1] as ArchitecturalStyleId) : null;
}




/** Normalize repeated trailing dots/ellipses so truncated text never renders double ellipses ("cover h......"). */
export function cleanEllipsis(raw: string): string {
  return raw
    .replace(/\.{2,}…+|…+\.{2,}|…{2,}|\.{4,}/g, "…")
    .replace(/\s*\.{3}$/g, "…");
}




const TRADE_PRODUCER_OPTIONS: readonly { id: TradeProducerGood; label: string; color?: string }[] = [
  { id: "none", label: "Off" },
  { id: "all", label: "All" },
  { id: "grain", label: "Grain", color: commodityColor("grain") },
  { id: "bread", label: "Bread", color: commodityColor("bread") },
  { id: "cloth", label: "Cloth", color: commodityColor("cloth") },
  { id: "bricks", label: "Bricks", color: commodityColor("bricks") },
  { id: "timber", label: "Timber", color: commodityColor("timber") },
  { id: "wine", label: "Wine", color: commodityColor("wine") },
];


const POLICY_METRICS: readonly { id: PolicyMetric; label: string; unit: string }[] = [
  { id: "policies", label: "Policies", unit: "policies" },
  { id: "firings", label: "Firings", unit: "fired today" },
  { id: "loops", label: "Loops", unit: "loop passes" },
  { id: "refusals", label: "Refusals", unit: "refused" },
  { id: "imports", label: "Imports", unit: "library imports" },
];

export type PolicyFilterTab = "all" | "cross" | "active" | "refused" | "imported";
export type CartFilterMode = "all" | "policy" | "hand";

const POLICY_TABS: readonly { id: PolicyFilterTab; label: string }[] = [
  { id: "all", label: "All" },
  { id: "cross", label: "Cross-Agent" },
  { id: "active", label: "Active" },
  { id: "refused", label: "Refused" },
  { id: "imported", label: "Imports" },
];

const ZOOMS: readonly { id: ZoomTier; label: string; lodLabel: string; key: string }[] = [
  { id: "street", label: "Street", lodLabel: "Street", key: "Z" },
  { id: "district", label: "District", lodLabel: "District", key: "X" },
  { id: "macro", label: "Region", lodLabel: "Regional Map", key: "C" },
];


const SPEEDS = [1, 2, 4, 8] as const;

/** Living-City Act I day-advancement cadence (contemplative 14s/day at 0.5×, unhurried 8s/day at 1×, fast timelapse at 8×). */
export function act1PlaybackStepSpec(speed: number, totalDays: number): { ms: number; step: number } {
  const s = Number.isFinite(speed) && speed > 0 ? speed : 1;
  if (s >= 8) return totalDays > 25 ? { ms: 220, step: 2 } : { ms: 160, step: 1 };
  if (s >= 4) return { ms: 800, step: 1 };
  if (s >= 2) return { ms: 2500, step: 1 };
  if (s < 0.75) return { ms: 14000, step: 1 };
  return { ms: 8000, step: 1 };
}

/** Living-City Act II (D101→D400) machine-era cadence across 0.5×/1×/2×/4×/8×. */
export function act2PlaybackStepSpec(speed: number): { ms: number; step: number } {
  const s = Number.isFinite(speed) && speed > 0 ? speed : 1;
  if (s >= 8) return { ms: 180, step: 4 };
  if (s >= 4) return { ms: 350, step: 2 };
  if (s >= 2) return { ms: 1000, step: 1 };
  if (s < 0.75) return { ms: 5600, step: 1 };
  return { ms: 3200, step: 1 };
}

/** Lightweight structural signature so unchanged 3.5s live catalog polls never trigger state churn or reset timers. */
export function runsCatalogSignature(list: readonly RunOption[]): string {
  let out = `${list.length}`;
  for (let i = 0; i < list.length; i++) {
    const r = list[i]!;
    const meta = getLiveRunMeta(r);
    out += `;${r.id}|${r.status ?? ""}|${r.days}|${meta.committed}|${meta.target}|${r.mtime ?? ""}|${r.finalScore ?? ""}|${r.afterlifeLastDay ?? ""}|${r.afterlifeRegime ?? ""}`;
  }
  return out;
}

export type RunArchiveSort = "score" | "newest" | "model" | "scale";
export type RunArchiveLabFilter = "all" | "openai" | "google" | "anthropic" | "thinkingmachines" | "synthetic";
export type RunArchiveScaleFilter = "all" | "20" | "10" | "5" | "3";
export type ObservatoryPanel = "none" | "findings" | "economy" | "archive";
export type ObservatoryEra = "swarm" | "machine";

export interface RunArchiveQuery {
  lab: RunArchiveLabFilter;
  scale: RunArchiveScaleFilter;
  hideSmoke: boolean;
  search: string;
  sort: RunArchiveSort;
}

export interface EnrichedRunOption extends RunOption {
  labId: ModelLabId;
  labName: string;
  labShort: string;
  labLogo: string;
  labColor: string;
  seriesHex: string;
  markerShape: ModelMarkerShape;
  dashArray: string;
  modelName: string;
  modelShort: string;
  rawModel: string;
  displayTitle: string;
  displaySubtitle: string;
  scenario: string;
  isSmoke: boolean;
  finalScore: number;
  mtime: number;
}

/** Enrich any RunOption with canonical ERiDU v11 model branding, distinct per-model palette, human title, scenario & smoke classification. */
export function enrichRunOption(run: RunOption): EnrichedRunOption {
  const brand = resolveModelBrand(run.rawModel ?? run.modelId, run.name);
  const formatted = formatRunDisplay({
    name: run.name,
    model: run.modelId ?? brand.modelName,
    agents: run.agents,
    seed: run.seed,
    scenario: run.scenario,
    kind: run.kind,
  });
  const labId: ModelLabId = run.kind === "synthetic" ? "synthetic" : (run.labId ?? brand.labId);
  const modelName = run.modelName ?? brand.modelName;
  const rawModel = run.rawModel ?? run.modelId ?? brand.rawModelId;
  // Distinct dashed stroke for GPT-6.2 Sol across Fig 1, Fig 2 & inline SVG legends (while GPT-6.2 Astra remains solid!)
  const isSolModel = /gpt-6\.2[\s-]*sol\b/i.test(`${modelName} ${rawModel} ${run.name}`);
  return {
    ...run,
    labId,
    labName: run.labName ?? brand.labName,
    labShort: run.isCommunityCity ? (run.submissionAuthor || "Open Eridu") : brand.labShort,
    labLogo: resolvePublicUrl(run.labLogo ?? brand.logoUrl),
    labColor: run.labColor ?? brand.accentHex,
    seriesHex: brand.seriesHex,
    markerShape: brand.markerShape,
    dashArray: isSolModel ? "6 3" : brand.dashArray,
    modelName,
    modelShort: brand.modelShort,
    rawModel,
    displayTitle: run.displayTitle ?? formatted.title,
    displaySubtitle: formatted.subtitle,
    scenario: run.scenario ?? formatted.scenario,
    isSmoke: run.isSmoke ?? formatted.isSmoke,
    finalScore: run.finalScore ?? 0,
    mtime: run.mtime ?? 0,
  };
}

/** Deterministic filter & sort pipeline for the ERiDU v11 Simulation Archive Run Chooser. */
export function filterAndSortRuns(runs: readonly RunOption[], query: RunArchiveQuery): EnrichedRunOption[] {
  const enriched = runs.map(enrichRunOption);
  const q = query.search.trim().toLowerCase();
  const filtered = enriched.filter((r) => {
    if (query.lab !== "all" && r.labId !== query.lab) return false;
    if (query.scale !== "all" && r.agents !== Number(query.scale)) return false;
    if (query.hideSmoke && r.isSmoke && query.lab !== "synthetic" && !q) return false;
    if (q) {
      const hay = `${r.displayTitle} ${r.displaySubtitle} ${r.modelName} ${r.labName} ${r.scenario} ${r.name} ${r.id} ${r.seed ?? ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return filtered.sort((a, b) => {
    if (query.sort === "newest") {
      if (b.mtime !== a.mtime) return b.mtime - a.mtime;
      if (b.finalScore !== a.finalScore) return b.finalScore - a.finalScore;
      return a.displayTitle.localeCompare(b.displayTitle);
    }
    if (query.sort === "model") {
      const cmp = a.modelName.localeCompare(b.modelName);
      if (cmp !== 0) return cmp;
      if ((b.agents ?? 0) !== (a.agents ?? 0)) return (b.agents ?? 0) - (a.agents ?? 0);
      return b.finalScore - a.finalScore;
    }
    if (query.sort === "scale") {
      if ((b.agents ?? 0) !== (a.agents ?? 0)) return (b.agents ?? 0) - (a.agents ?? 0);
      if (b.finalScore !== a.finalScore) return b.finalScore - a.finalScore;
      return a.displayTitle.localeCompare(b.displayTitle);
    }
    // Default: "score" · real runs ranked by score, smoke/synthetic cleanly ordered
    if (a.kind !== b.kind && query.lab === "all") return a.kind === "real" ? -1 : 1;
    if (b.finalScore !== a.finalScore) return b.finalScore - a.finalScore;
    if (b.mtime !== a.mtime) return b.mtime - a.mtime;
    return a.displayTitle.localeCompare(b.displayTitle);
  });
}


function isMonochromeLabLogo(labId?: string): boolean {
  // thinkingmachines.svg is natively hollow frost-white (#f1f5f9 with subtle inner fill-opacity)
  return labId === "openai" || labId === "xai" || labId === "anthropic";
}


/** Global log10 bar width [4..100%] across the entire Simulation Archive (never rescales when filtering!). */
export function globalLogBarPct(score: number, minScore: number, maxScore: number): number {
  if (!Number.isFinite(score) || score <= 0) return 0;
  const lo = Math.log10(Math.max(10, minScore));
  const hi = Math.log10(Math.max(Math.max(10, minScore) * 10, maxScore));
  const cur = Math.log10(Math.max(10, score));
  const t = hi > lo ? (cur - lo) / (hi - lo) : 1;
  return Math.max(4, Math.min(100, t * 100));
}

/** True statistical median (averaging the two middle values for even n). */
export function computeMedian(values: readonly number[]): number {
  const clean = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  const n = clean.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? clean[mid]! : (clean[mid - 1]! + clean[mid]!) / 2;
}

/** Strictly require verified 10-day <0.1%/day terminal stall (NEVER trust stale afterlifeRegime==="stalled" without stallVerified!). */
export function isVerifiedStallRun(
  run: Pick<RunOption, "afterlifeRegime" | "afterlifeStallVerified">,
): boolean {
  return run.afterlifeStallVerified === true;
}

/** Resolve effective afterlife regime, downgrading unverified stale "stalled" metadata strictly to "incomplete". */
export function effectiveRunAfterlifeRegime(
  run: Pick<RunOption, "afterlifeRegime" | "afterlifeStallVerified">,
): AfterlifeRegime {
  const reg = run.afterlifeRegime ?? "none";
  if (reg === "stalled") {
    return run.afterlifeStallVerified === true ? "stalled" : "incomplete";
  }
  return reg;
}


/** Unified Figure 2 tooltip + legend status formatter honoring declining vs flat verified early stops (`Reversal D140` vs `Stalled D163`). */
export function formatFig2SeriesStatus(
  series: Pick<AfterlifeSeries, "regime" | "stallVerified" | "lastDay" | "targetDay" | "multToEnd">,
): { effRegime: AfterlifeRegime; tooltipRegimeLabel: string; legendLabel: string; isVerifiedStall: boolean; isIncomplete: boolean } {
  const isVerifiedStall = series.stallVerified === true;
  const isIncomplete = !isVerifiedStall && (series.regime === "incomplete" || series.lastDay < series.targetDay);
  const effRegime: AfterlifeRegime = isVerifiedStall
    ? series.regime === "reversal"
      ? "reversal"
      : "stalled"
    : isIncomplete || series.regime === "stalled"
      ? "incomplete"
      : series.regime;
  const tooltipRegimeLabel = formatRegimeBadge(effRegime, series.lastDay).label;
  const legendLabel = isVerifiedStall
    ? tooltipRegimeLabel
    : isIncomplete
      ? `Incomplete · Last recorded D${series.lastDay}`
      : `${series.multToEnd.toFixed(1)}×`;
  return { effRegime, tooltipRegimeLabel, legendLabel, isVerifiedStall, isIncomplete };
}





/** ONE shared authoritative run-counting utility used by Archive, Findings, and lab chips so denominators ALWAYS reconcile 100%! */
export function countRuns(runs: readonly RunOption[]) {
  const enriched = runs.map(enrichRunOption);
  const realRuns = enriched.filter((r) => r.kind === "real");
  const aiLabRuns = realRuns.filter((r) => !r.isSmoke && !r.isCommunityCity && !r.id.startsWith("cities/") && !/^open ?eridu$/i.test(r.scenario ?? ""));
  const smokeRuns = realRuns.filter((r) => r.isSmoke);
  const benchmarkRuns = enriched.filter((r) => r.kind === "synthetic");
  const aiLabCount = new Set(
    aiLabRuns.filter((r) => r.labId !== "unknown" && r.labId !== "synthetic").map((r) => r.labId),
  ).size;
  const withAfterlife = aiLabRuns.filter((r) => r.afterlifeLastDay != null && r.afterlifeLastDay > 100);
  return {
    enriched,
    realRuns,
    aiLabRuns,
    smokeRuns,
    benchmarkRuns,
    aiLabCount,
    withAfterlife,
    totalPool: enriched.length,
  };
}

/** Exact Simulation Archive header arithmetic (separating AI-lab runs, Stress Benchmarks & smoke tests). */
export function computeArchiveCounts(
  runs: readonly RunOption[],
  visibleCount: number,
  hideSmoke: boolean,
): {
  recordedRuns: number;
  aiLabRuns: number;
  aiLabCount: number;
  benchmarkCount: number;
  smokeCount: number;
  hiddenSmokeCount: number;
  totalPool: number;
  showing: number;
} {
  const c = countRuns(runs);
  return {
    recordedRuns: c.aiLabRuns.length,
    aiLabRuns: c.aiLabRuns.length,
    aiLabCount: c.aiLabCount,
    benchmarkCount: c.benchmarkRuns.length,
    smokeCount: c.smokeRuns.length,
    hiddenSmokeCount: hideSmoke ? c.smokeRuns.length : 0,
    totalPool: c.totalPool,
    showing: visibleCount,
  };
}

/** Generate a clean, accurate BibTeX citation for Project ERiDU v11 with honest model-pin reproducibility disclosure. */
export function buildBibtexCitation(opts?: {
  runName?: string;
  title?: string;
  modelId?: string;
  pinStatus?: string;
  seed?: string;
  rulesSha?: string;
  day?: number;
  score?: number;
  isSandbox?: boolean;
  isLive?: boolean;
  committedDays?: number;
  targetDays?: number;
}): string {
  const key = opts?.runName
    ? `eridu_v11_${opts.runName.replace(/[^a-z0-9]+/gi, "_").toLowerCase()}`
    : "project_eridu_v11_2026";
  const isSandbox = Boolean(
    opts?.isSandbox ||
      /^sandbox-/i.test(opts?.runName ?? "") ||
      /^mock:/i.test(opts?.modelId ?? ""),
  );
  const noteParts: string[] = [];
  if (opts?.runName) noteParts.push(`Run: ${opts.runName}`);
  if (isSandbox) {
    noteParts.push("Regime: Deterministic Bot Sandbox (0 API keys)");
  } else if (opts?.modelId) {
    noteParts.push(`Model: ${opts.modelId}`);
  }
  if (opts?.seed) noteParts.push(`Seed: ${opts.seed}`);
  if (opts?.rulesSha) noteParts.push(`Rules SHA: ${opts.rulesSha.slice(0, 12)}`);
  if (opts?.isLive) {
    const c = opts.committedDays ?? opts.day ?? 1;
    const t = opts.targetDays ?? Math.max(c, 100);
    noteParts.push(`Status: Live In-Progress Run (Day ${c}/${t})`);
  }
  if (opts?.score !== undefined && opts?.day !== undefined) {
    noteParts.push(`Day ${opts.day} Score: ${Math.round(opts.score).toLocaleString("en-US")}`);
  }
  if (!isSandbox) {
    noteParts.push(
      opts?.pinStatus === "verified"
        ? "Model snapshot pin verified"
        : "Reproducibility note: model recorded under live provider alias (immutable digest unpinned)",
    );
  }
  const title = opts?.title
    ? `Project ERiDU ${VERSION}: ${opts.title}`
    : `Project ERiDU ${VERSION}: Multi-Agent Civilization Benchmark and Observatory`;
  return [
    `@misc{${key},`,
    `  title = {${title}},`,
    `  author = {Project ERiDU Contributors},`,
    `  year = {2026},`,
    `  version = {${VERSION}},`,
    `  note = {${noteParts.join("; ")}},`,
    `}`,
  ].join("\n");
}

/** Exported Findings CSV header including explicit `afterlife_stall_verified` verification flag. */
export const FINDINGS_CSV_HEADER =
  "run_name,lab,model,raw_model,pin_status,rules_sha256,agents,seed,days,day100_score,per_agent_score,afterlife_last_day,afterlife_score,afterlife_early_gain,afterlife_late_gain,afterlife_accel,afterlife_regime,afterlife_stall_verified,exclusion_reason";

/** Canonical publication-safe afterlife regime string for CSV/JSON exports (NEVER emits `stalled` unless `stallVerified === true`). */
export function exportAfterlifeRegimeValue(
  r: Pick<RunOption, "afterlifeRegime" | "afterlifeStallVerified" | "afterlifeLastDay">,
): string {
  const eff = effectiveRunAfterlifeRegime(r);
  if (eff === "incomplete" && r.afterlifeLastDay) {
    return `incomplete_day_${r.afterlifeLastDay}`;
  }
  return eff;
}

export interface UnavailableContinuationInfo {
  kind: "error" | "missing";
  message: string;
}

export type UnavailableContinuationArg = string | UnavailableContinuationInfo | null | undefined;

export function normalizeUnavailableContinuation(
  arg?: UnavailableContinuationArg,
): UnavailableContinuationInfo | null {
  if (!arg) return null;
  if (typeof arg === "string") {
    const trimmed = arg.trim();
    return trimmed ? { kind: "error", message: trimmed } : null;
  }
  return {
    kind: arg.kind === "missing" ? "missing" : "error",
    message: arg.message || (arg.kind === "missing" ? "HTTP 404 continuation missing" : "Continuation load failed"),
  };
}

/** True iff the catalog advertised a post-agent continuation for this run (distinct from genuine non-continued runs!). */
export function isCatalogAdvertisedContinuation(
  run?: Pick<RunOption, "afterlifeLastDay" | "afterlifeRegime"> | null,
): boolean {
  if (!run) return false;
  return Boolean(
    (run.afterlifeLastDay != null && run.afterlifeLastDay > 100) ||
    (run.afterlifeRegime != null && run.afterlifeRegime !== "none"),
  );
}

/**
 * Resolve the authoritative Day 100 baseline score strictly from catalog or exact Day `totalDays` data.
 * NEVER substitutes an earlier Act I frame score (e.g. Day 68 `614,498`) as `finalScore` / `day100Score`!
 */
export function resolveAuthoritativeDay100Score(
  activeRunFinalScore: number | null | undefined,
  frameDay: number | null | undefined,
  frameTotalDays: number | null | undefined,
  frameScore: number | null | undefined,
  timeline?: readonly TimelineDayPoint[] | null,
): number | undefined {
  if (activeRunFinalScore != null && Number.isFinite(activeRunFinalScore) && activeRunFinalScore > 0) {
    return activeRunFinalScore;
  }
  if (
    frameTotalDays != null &&
    frameTotalDays > 0 &&
    frameDay === frameTotalDays &&
    frameScore != null &&
    Number.isFinite(frameScore) &&
    frameScore > 0
  ) {
    return frameScore;
  }
  if (timeline && timeline.length > 0 && frameTotalDays != null && frameTotalDays > 0) {
    const endPt = timeline.find((p) => p.day === frameTotalDays && Number.isFinite(p.score) && p.score > 0);
    if (endPt) return endPt.score;
  }
  return undefined;
}

export interface PersistedAfterlifeState {
  loaded: Record<string, AfterlifeSeries>;
  unavailable: Record<string, UnavailableContinuationInfo>;
}

/**
 * Persist an observed continuation load outcome (ok / HTTP 500 error / catalog-advertised HTTP 404 missing)
 * across run switches so Archive, Run Spec, and Findings NEVER revert to stale catalog scores after switching runs.
 * Clears a persisted failure ONLY when a subsequent load/Retry succeeds with `status === "ok"`.
 */
export function applyAfterlifeLoadToPersistedMaps(
  prev: PersistedAfterlifeState,
  runName: string,
  result: AfterlifeLoadResult,
  catalogAdvertised: boolean,
): PersistedAfterlifeState {
  if (result.status === "ok" && result.series) {
    const nextLoaded = { ...prev.loaded, [runName]: result.series };
    if (!(runName in prev.unavailable)) return { loaded: nextLoaded, unavailable: prev.unavailable };
    const nextUnavail = { ...prev.unavailable };
    delete nextUnavail[runName];
    return { loaded: nextLoaded, unavailable: nextUnavail };
  }
  if (result.status === "error" || (result.status === "missing" && catalogAdvertised)) {
    const info: UnavailableContinuationInfo =
      result.status === "missing"
        ? { kind: "missing", message: "HTTP 404 continuation missing" }
        : { kind: "error", message: result.error || "Continuation load failed" };
    const nextUnavail = { ...prev.unavailable, [runName]: info };
    if (!(runName in prev.loaded)) return { loaded: prev.loaded, unavailable: nextUnavail };
    const nextLoaded = { ...prev.loaded };
    delete nextLoaded[runName];
    return { loaded: nextLoaded, unavailable: nextUnavail };
  }
  return prev;
}

/**
 * Strictly prefix-invariant causal Act II 3D visual state derived ONLY from `series.points` observed at or before `afterlifeDay`
 * (NEVER reads `series.lastDay`, `series.stallVerified`, `series.regime`, or any point `> afterlifeDay`!).
 * When the observed trailing contiguous `<0.1%/day` streak up to `afterlifeDay` reaches `>= 10`:
 *   - emits `"reversal"` if net change over those 10 days is negative (`score[last] < score[last - 10]`),
 *   - emits `"stalled"` otherwise (flat / non-negative plateau).
 */
export function computeCausalAct2VisualState(
  series: Pick<AfterlifeSeries, "points" | "d100Score">,
  afterlifeDay: number,
  act1TotalDays = 100,
): { progress: number; regime: AfterlifeRegime; gainRatio: number; scoreMultiplier: number; peakScoreMultiplier: number } {
  const protoSpan = Math.max(1, 400 - act1TotalDays);
  const progress = Math.max(0, Math.min(1, (afterlifeDay - act1TotalDays) / protoSpan));
  const observed = series.points
    .filter((p) => p.day <= afterlifeDay)
    .sort((a, b) => a.day - b.day);
  const byDay = new Map<number, number>();
  for (const p of observed) byDay.set(p.day, p.score);

  const d100Base = Math.max(1, byDay.get(act1TotalDays) ?? observed[0]?.score ?? series.d100Score ?? 1);
  const exactScore = byDay.get(afterlifeDay);
  const scoreMultiplier = exactScore != null ? Math.max(1, exactScore / d100Base) : 1;
  // Sol R3 P0-1: Strictly causal high-water peak multiplier over observed [D100..afterlifeDay] (zero future leak on rewind).
  const peakScoreMultiplier = observed.reduce((m, p) => Math.max(m, p.score / d100Base), 1);

  // Strictly causal trailing contiguous `<0.1%/day` flat streak computed ONLY from `observed` (zero future lookahead!).
  let flatStreak = 0;
  for (let i = observed.length - 1; i >= 1; i--) {
    const cur = observed[i]!;
    const prev = observed[i - 1]!;
    if (cur.day === prev.day + 1 && prev.score > 0 && cur.score < prev.score * 1.001) {
      flatStreak++;
    } else {
      break;
    }
  }
  if (flatStreak >= 10) {
    const lastPt = observed[observed.length - 1]!;
    const tenAgo = observed[observed.length - 11]!;
    if (lastPt.score < tenAgo.score) {
      return { progress, regime: "reversal", gainRatio: 0.15, scoreMultiplier, peakScoreMultiplier };
    }
    return { progress, regime: "stalled", gainRatio: 0.1, scoreMultiplier, peakScoreMultiplier };
  }

  const preCapDay = afterlifeDay === 400 && byDay.has(399) ? 399 : afterlifeDay;
  const elapsed = Math.max(1, preCapDay - act1TotalDays);
  const earlyEnd =
    elapsed >= 30
      ? act1TotalDays + 30
      : elapsed >= 2
        ? act1TotalDays + Math.floor(elapsed / 2)
        : preCapDay;
  const recentStart =
    elapsed >= 30
      ? Math.max(act1TotalDays, preCapDay - 30)
      : elapsed >= 2
        ? earlyEnd
        : act1TotalDays;

  const sStart = byDay.get(act1TotalDays) ?? d100Base;
  const sEarlyEnd = byDay.get(earlyEnd) ?? exactScore ?? sStart;
  const sRecStart = byDay.get(recentStart) ?? sStart;
  const sRecEnd = byDay.get(preCapDay) ?? exactScore ?? sStart;

  const earlyMean = (sEarlyEnd - sStart) / Math.max(1, earlyEnd - act1TotalDays);
  const recentMean = (sRecEnd - sRecStart) / Math.max(1, preCapDay - recentStart);

  if (!Number.isFinite(earlyMean) || earlyMean <= 0) {
    return { progress, regime: "undefined", gainRatio: 0.5, scoreMultiplier, peakScoreMultiplier };
  }
  if (!Number.isFinite(recentMean) || recentMean <= 0) {
    return { progress, regime: "reversal", gainRatio: 0.15, scoreMultiplier, peakScoreMultiplier };
  }
  const ratio = Math.round((recentMean / earlyMean) * 1000) / 1000;
  const regime: AfterlifeRegime = ratio > 1.5 ? "accelerating" : ratio >= 0.9 ? "linear" : "decelerating";
  return { progress, regime, gainRatio: ratio, scoreMultiplier, peakScoreMultiplier };
}

export interface PublishedContinuationSummary {
  hasContinuation: boolean;
  lastDay: number | null;
  targetDay: number;
  finalScore: number | null;
  earlyMeanGain: number | null;
  lateMeanGain: number | null;
  accel: number | null;
  regime: AfterlifeRegime;
  exportRegime: string;
  stallVerified: boolean;
  isIncomplete: boolean;
  isValid: boolean;
  catalogMismatch: boolean;
  verifiedBySeries: boolean;
  loadFailed?: boolean;
  unavailableKind?: "error" | "missing";
  loadError?: string;
}

/** Format authoritative protocol target suffix (`→ D400 Machine`, `(stopped D163)`, or `(last recorded D130)`). */
export function formatProtocolContinuationSuffix(
  pub: Pick<PublishedContinuationSummary, "hasContinuation" | "lastDay" | "targetDay" | "stallVerified" | "isIncomplete" | "isValid">,
  arrow = "→",
): string {
  if (!pub.hasContinuation) return "";
  const target = Math.max(400, pub.targetDay || 400);
  if (pub.stallVerified && pub.lastDay != null && pub.lastDay < target) {
    return ` ${arrow} D${target} Machine (stopped D${pub.lastDay})`;
  }
  if ((pub.isIncomplete || !pub.isValid) && pub.lastDay != null && pub.lastDay < target) {
    return ` ${arrow} D${target} Machine (last recorded D${pub.lastDay})`;
  }
  return ` ${arrow} D${target} Machine`;
}

/** ONE canonical validity predicate for continuation series across Dock, Live Card, Score Pill, Playback, and 3D scene. */
export function isValidAfterlifeSeries(
  s: MaybeValidatedSeries | null | undefined,
): s is AfterlifeSeries {
  return Boolean(s && s.valid !== false && s.contiguous !== false);
}


/** Resolve unified Archive table & Featured Story Card continuation score/badge strictly honoring live/server validation & load errors. */
export function resolveArchiveRunDisplay(
  run: Pick<
    RunOption,
    | "finalScore"
    | "afterlifeLastDay"
    | "afterlifeTargetDay"
    | "afterlifeLastScore"
    | "afterlifeEarlyGain"
    | "afterlifeLateGain"
    | "afterlifeAccel"
    | "afterlifeRegime"
    | "afterlifeStallVerified"
    | "isCommunityCity"
  >,
  loadedSeries?: MaybeValidatedSeries | null,
  loadError?: UnavailableContinuationArg,
): {
  hasContinuation: boolean;
  score: number | null;
  scoreText: string;
  badgeLabel: string;
  badgeCls: string;
  isValid: boolean;
  catalogMismatch: boolean;
  loadFailed: boolean;
  unavailableKind?: "error" | "missing";
  lastDay: number | null;
  targetDay: number;
} {
  const pub = resolvePublishedContinuationSummary(run, loadedSeries, loadError);
  if (pub.loadFailed) {
    return {
      hasContinuation: true,
      score: null,
      scoreText: "…",
      badgeLabel: pub.unavailableKind === "missing" ? "Missing" : "Load failed",
      badgeCls: "reg-stalled",
      isValid: false,
      catalogMismatch: false,
      loadFailed: true,
      unavailableKind: pub.unavailableKind,
      lastDay: null,
      targetDay: pub.targetDay,
    };
  }
  if (!pub.hasContinuation) {
    return {
      hasContinuation: false,
      score: null,
      scoreText: "",
      badgeLabel: "…",
      badgeCls: "reg-none",
      isValid: true,
      catalogMismatch: false,
      loadFailed: false,
      lastDay: null,
      targetDay: pub.targetDay,
    };
  }
  if (!pub.isValid) {
    return {
      hasContinuation: true,
      score: null,
      scoreText: "…",
      badgeLabel: "Invalid",
      badgeCls: "reg-stalled",
      isValid: false,
      catalogMismatch: pub.catalogMismatch,
      loadFailed: false,
      lastDay: pub.lastDay,
      targetDay: pub.targetDay,
    };
  }
  if (pub.catalogMismatch) {
    return {
      hasContinuation: true,
      score: pub.finalScore,
      scoreText: pub.finalScore != null ? formatCompact(pub.finalScore) : "…",
      badgeLabel: "Mismatch",
      badgeCls: "reg-stalled",
      isValid: true,
      catalogMismatch: true,
      loadFailed: false,
      lastDay: pub.lastDay,
      targetDay: pub.targetDay,
    };
  }
  const reg = formatRegimeBadge(pub.regime, pub.lastDay);
  return {
    hasContinuation: true,
    score: pub.finalScore,
    scoreText: pub.finalScore != null ? formatCompact(pub.finalScore) : "",
    badgeLabel: reg.label,
    badgeCls: reg.cls,
    isValid: true,
    catalogMismatch: false,
    loadFailed: false,
    lastDay: pub.lastDay,
    targetDay: pub.targetDay,
  };
}

/** Pure keyboard navigation target for the Act II slider so `Home` strictly matches `aria-valuemin` (`safeTotal`). */
export function act2SliderKeyTarget(
  key: string,
  curDay: number,
  safeTotal: number,
  maxAfterDay: number,
): { kind: "act1" | "act2"; day: number } | null {
  if (key === "ArrowRight") return { kind: "act2", day: Math.min(maxAfterDay, curDay + 1) };
  if (key === "ArrowLeft") {
    if (curDay <= safeTotal + 1) return { kind: "act1", day: safeTotal };
    return { kind: "act2", day: Math.max(safeTotal + 1, curDay - 1) };
  }
  if (key === "End") return { kind: "act2", day: maxAfterDay };
  if (key === "Home") return { kind: "act1", day: safeTotal };
  return null;
}


/** RFC 4180 CSV cell escaping (quotes and doubles internal `"` whenever needed; `alwaysQuote` for text columns). */
export function escapeCsvCell(val: string | number | null | undefined, alwaysQuote = false): string {
  const s = val == null ? "" : String(val);
  if (alwaysQuote || /[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * ONE canonical single-revision continuation resolver shared across Run Spec, Findings CSV, Findings JSON,
 * Copied Run Provenance, Figure 2 representative-run ranking, and Figure 3 Regime Map:
 *   - If a validated `loadedSeries` is provided, derives ALL fields from that one series (and flags `catalogMismatch`
 *     if catalog differed on lastDay, lastScore, regime, d100Score, earlyMeanGain, lateMeanGain, or accelRatio).
 *   - Whenever the effective regime is `incomplete` / invalid / `none`, blanks `earlyMeanGain`, `lateMeanGain`, and `accel` (`null`),
 *     and blanks `finalScore` when no valid fetched series verified the truncated endpoint (NEVER pairs stale D400 `519M` with `incomplete_day_130`!).
 */
export function resolvePublishedContinuationSummary(
  run: Pick<
    RunOption,
    | "finalScore"
    | "afterlifeLastDay"
    | "afterlifeTargetDay"
    | "afterlifeLastScore"
    | "afterlifeEarlyGain"
    | "afterlifeLateGain"
    | "afterlifeAccel"
    | "afterlifeRegime"
    | "afterlifeStallVerified"
    | "isCommunityCity"
  >,
  loadedSeries?: MaybeValidatedSeries | null,
  loadError?: UnavailableContinuationArg,
): PublishedContinuationSummary {
  // R34/R35 (Sol P1 #1): Active continuation load failure (HTTP 500) OR catalog-advertised HTTP 404 suppresses stale catalog metrics across ALL surfaces!
  const unavailable = normalizeUnavailableContinuation(loadError);
  if (unavailable) {
    const isMissing = unavailable.kind === "missing";
    return {
      hasContinuation: true,
      lastDay: null,
      targetDay: 400,
      finalScore: null,
      earlyMeanGain: null,
      lateMeanGain: null,
      accel: null,
      regime: "incomplete",
      exportRegime: isMissing ? "missing_artifact" : "load_error",
      stallVerified: false,
      isIncomplete: true,
      isValid: false,
      catalogMismatch: false,
      verifiedBySeries: false,
      loadFailed: true,
      unavailableKind: unavailable.kind,
      loadError: unavailable.message,
    };
  }
  if (loadedSeries) {
    const targetDay = run.isCommunityCity ? (loadedSeries.targetDay || run.afterlifeTargetDay || 400) : 400;
    const isContiguous = loadedSeries.contiguous !== false;
    // R34 (Sol P1 #1): Exact ±1 rounding-unit Day 100 baseline parity (matching brand.ts & all 76 on-disk corpus runs!).
    const d100Drift = Boolean(
      run.finalScore != null &&
      run.finalScore > 0 &&
      Math.abs(loadedSeries.d100Score - run.finalScore) > 1,
    );
    const exceedsTarget = loadedSeries.lastDay > targetDay || loadedSeries.lastDay > loadedSeries.targetDay;
    const isValid = loadedSeries.valid !== false && isContiguous && !d100Drift && !exceedsTarget;
    const stallVerified = isValid && loadedSeries.stallVerified === true;
    const lastDay = loadedSeries.lastDay;
    const isIncomplete =
      !stallVerified &&
      (!isValid || loadedSeries.regime === "incomplete" || loadedSeries.lastDay < targetDay);
    const regime: AfterlifeRegime = stallVerified
      ? loadedSeries.regime === "reversal"
        ? "reversal"
        : "stalled"
      : isIncomplete
        ? "incomplete"
        : loadedSeries.regime === "stalled"
          ? "incomplete"
          : loadedSeries.regime;
    const exportRegime = regime === "incomplete" && lastDay ? `incomplete_day_${lastDay}` : regime;
    const catalogReg = effectiveRunAfterlifeRegime(run);
    const earlyDrift = Boolean(
      run.afterlifeEarlyGain != null &&
      Number.isFinite(run.afterlifeEarlyGain) &&
      Math.abs(run.afterlifeEarlyGain - loadedSeries.earlyMeanGain) >
        Math.max(10, Math.abs(loadedSeries.earlyMeanGain) * 0.02),
    );
    const lateDrift = Boolean(
      run.afterlifeLateGain != null &&
      Number.isFinite(run.afterlifeLateGain) &&
      Math.abs(run.afterlifeLateGain - loadedSeries.lateMeanGain) >
        Math.max(10, Math.abs(loadedSeries.lateMeanGain) * 0.02),
    );
    // R34 (Opus P2 #9): Match 3dp classification precision (`0.0015`, down from `0.05`).
    const accelDrift = Boolean(
      run.afterlifeAccel != null &&
      Number.isFinite(run.afterlifeAccel) &&
      (loadedSeries.accelRatio == null || Math.abs(run.afterlifeAccel - loadedSeries.accelRatio) > 0.0015),
    );
    const catalogMismatch = Boolean(
      !isValid ||
      d100Drift ||
      (run.afterlifeLastDay != null && run.afterlifeLastDay !== loadedSeries.lastDay) ||
      (run.afterlifeLastScore != null &&
        run.afterlifeLastScore > 0 &&
        Math.abs(run.afterlifeLastScore - loadedSeries.lastScore) > Math.max(10, loadedSeries.lastScore * 0.005)) ||
      (run.afterlifeRegime != null && catalogReg !== regime) ||
      earlyDrift ||
      lateDrift ||
      accelDrift,
    );
    const hasExactEndpoint = loadedSeries.points.some((p) => p.day === loadedSeries.lastDay);
    const finalScore = isValid && hasExactEndpoint ? loadedSeries.lastScore : null;
    const allowWindowMetrics = isValid && !isIncomplete && !stallVerified && regime !== "none";
    return {
      hasContinuation: lastDay > 100,
      lastDay,
      targetDay,
      finalScore,
      earlyMeanGain: allowWindowMetrics && Number.isFinite(loadedSeries.earlyMeanGain) ? loadedSeries.earlyMeanGain : null,
      lateMeanGain: allowWindowMetrics && Number.isFinite(loadedSeries.lateMeanGain) ? loadedSeries.lateMeanGain : null,
      accel:
        allowWindowMetrics && loadedSeries.accelRatio != null && Number.isFinite(loadedSeries.accelRatio)
          ? loadedSeries.accelRatio
          : null,
      regime,
      exportRegime,
      stallVerified,
      isIncomplete,
      isValid,
      catalogMismatch,
      verifiedBySeries: true,
    };
  }

  const targetDay = run.isCommunityCity
    ? (run.afterlifeTargetDay ?? run.afterlifeLastDay ?? 400)
    : Math.max(400, run.afterlifeTargetDay ?? 400);
  const hasContinuation = run.afterlifeLastDay != null && run.afterlifeLastDay > 100;
  const lastDay = hasContinuation ? run.afterlifeLastDay! : null;
  const stallVerified = hasContinuation && isVerifiedStallRun(run);
  const rawEff = effectiveRunAfterlifeRegime(run);
  const isIncomplete = hasContinuation && !stallVerified && (rawEff === "incomplete" || (lastDay ?? 0) < targetDay);
  const regime: AfterlifeRegime = !hasContinuation
    ? "none"
    : stallVerified
      ? rawEff === "reversal"
        ? "reversal"
        : "stalled"
      : isIncomplete
        ? "incomplete"
        : rawEff;
  const exportRegime = regime === "incomplete" && lastDay ? `incomplete_day_${lastDay}` : regime;

  // Without a matching fetched series, NEVER publish stale catalog D400 score or window gains for an incomplete run!
  if (!hasContinuation || isIncomplete || regime === "none") {
    return {
      hasContinuation,
      lastDay,
      targetDay,
      finalScore: null,
      earlyMeanGain: null,
      lateMeanGain: null,
      accel: null,
      regime,
      exportRegime,
      stallVerified: false,
      isIncomplete,
      isValid: !isIncomplete,
      catalogMismatch: Boolean(isIncomplete && run.afterlifeLastScore && run.afterlifeLastScore > 0),
      verifiedBySeries: false,
    };
  }

  const finalScore = run.afterlifeLastScore != null && run.afterlifeLastScore > 0 ? run.afterlifeLastScore : null;
  const allowWindowMetrics = !stallVerified;
  return {
    hasContinuation: true,
    lastDay,
    targetDay,
    finalScore,
    earlyMeanGain:
      allowWindowMetrics && run.afterlifeEarlyGain !== undefined && Number.isFinite(run.afterlifeEarlyGain)
        ? run.afterlifeEarlyGain
        : null,
    lateMeanGain:
      allowWindowMetrics && run.afterlifeLateGain !== undefined && Number.isFinite(run.afterlifeLateGain)
        ? run.afterlifeLateGain
        : null,
    accel:
      allowWindowMetrics && run.afterlifeAccel != null && Number.isFinite(run.afterlifeAccel)
        ? run.afterlifeAccel
        : null,
    regime,
    exportRegime,
    stallVerified,
    isIncomplete: false,
    isValid: true,
    catalogMismatch: false,
    verifiedBySeries: false,
  };
}

/** Derive publication-safe exclusion reason strictly from `resolvePublishedContinuationSummary` (NEVER blank on incomplete/mismatch/load_error!). */
export function computePublicationExclusionReason(
  r: Pick<
    RunOption,
    | "finalScore"
    | "afterlifeLastDay"
    | "afterlifeLastScore"
    | "afterlifeEarlyGain"
    | "afterlifeLateGain"
    | "afterlifeAccel"
    | "afterlifeRegime"
    | "afterlifeStallVerified"
  >,
  loadedSeries?: MaybeValidatedSeries | null,
  loadError?: UnavailableContinuationArg,
): string {
  const pub = resolvePublishedContinuationSummary(r, loadedSeries, loadError);
  if (pub.loadFailed) return pub.unavailableKind === "missing" ? "missing_artifact" : "load_error";
  if (!pub.hasContinuation) return "no_afterlife_continuation";
  if (pub.stallVerified || pub.regime === "stalled") return `early_stop_day_${pub.lastDay ?? ""}`;
  if (pub.regime === "incomplete" || pub.isIncomplete || !pub.isValid) {
    return pub.exportRegime.startsWith("incomplete")
      ? pub.exportRegime
      : pub.lastDay
        ? `incomplete_day_${pub.lastDay}`
        : "incomplete_continuation";
  }
  if (pub.catalogMismatch) return "catalog_mismatch";
  if (pub.regime === "undefined") return "non_positive_early_mean_gain";
  return "";
}

/** Compute Figure 3 Autonomous Machine Regime Map strictly from `resolvePublishedContinuationSummary` (moves mismatched/incomplete/failed/missing runs to strip!). */
export function computeFig3RegimeData(
  cohortWithAfterlife: readonly EnrichedRunOption[],
  loadedSeriesMap?: ReadonlyMap<string, MaybeValidatedSeries>,
  failedAfterlifeMap?: ReadonlyMap<string, string | UnavailableContinuationInfo>,
): {
  plotted: Array<{ run: EnrichedRunOption; perAgent: number; accel: number; regime: AfterlifeRegime }>;
  excluded: Array<{ run: EnrichedRunOption; perAgent: number; regime: AfterlifeRegime; reason: string; badge: string }>;
  labCounts: Map<ModelLabId, number>;
} {
  const plotted: Array<{ run: EnrichedRunOption; perAgent: number; accel: number; regime: AfterlifeRegime }> = [];
  const excluded: Array<{ run: EnrichedRunOption; perAgent: number; regime: AfterlifeRegime; reason: string; badge: string }> = [];
  const labCounts = new Map<ModelLabId, number>();
  for (const r of cohortWithAfterlife) {
    if (!r.agents || r.agents <= 0 || r.finalScore <= 0) continue;
    labCounts.set(r.labId, (labCounts.get(r.labId) ?? 0) + 1);
    const perAgent = r.finalScore / r.agents;
    const pub = resolvePublishedContinuationSummary(r, loadedSeriesMap?.get(r.name), failedAfterlifeMap?.get(r.name));
    if (pub.loadFailed) {
      const isMissing = pub.unavailableKind === "missing";
      excluded.push({
        run: r,
        perAgent,
        regime: "incomplete",
        reason: pub.loadError || (isMissing ? "Continuation artifact missing (HTTP 404)" : "Continuation load failed"),
        badge: isMissing ? "Missing (404)" : "Load failed",
      });
    } else if (pub.stallVerified || pub.regime === "stalled") {
      const isDecliningStop = pub.regime === "reversal";
      excluded.push({
        run: r,
        perAgent,
        regime: isDecliningStop ? "reversal" : "stalled",
        reason: isDecliningStop
          ? `10 consecutive declining days · stopped at D${pub.lastDay ?? "?"}`
          : `10 consecutive days <0.1%/day · stopped at D${pub.lastDay ?? "?"}`,
        badge: isDecliningStop ? `Reversal D${pub.lastDay ?? "?"}` : `Stalled D${pub.lastDay ?? "?"}`,
      });
    } else if (!pub.isValid || pub.isIncomplete || pub.regime === "incomplete") {
      excluded.push({
        run: r,
        perAgent,
        regime: "incomplete",
        reason: `Incomplete or invalid continuation (ended D${pub.lastDay ?? "?"})`,
        badge: `Incomplete · Last recorded D${pub.lastDay ?? "?"}`,
      });
    } else if (pub.catalogMismatch) {
      excluded.push({
        run: r,
        perAgent,
        regime: "incomplete",
        reason: `Catalog metadata conflicts with fetched continuation series`,
        badge: `Mismatch · D${pub.lastDay ?? "?"}`,
      });
    } else if (pub.regime === "reversal") {
      excluded.push({
        run: r,
        perAgent,
        regime: "reversal",
        reason: `Late 30d mean gain ≤ 0 after positive early growth`,
        badge: "Reversal (late 30d gain ≤ 0)",
      });
    } else if (pub.regime === "undefined" || pub.accel == null || !Number.isFinite(pub.accel) || pub.accel <= 0) {
      excluded.push({
        run: r,
        perAgent,
        regime: "undefined",
        reason: `Early 30d mean gain ≤ 0 · ratio undefined`,
        badge: "Undefined (early 30d gain ≤ 0)",
      });
    } else {
      plotted.push({ run: r, perAgent, accel: pub.accel, regime: pub.regime });
    }
  }
  return { plotted, excluded, labCounts };
}

/** Live cohort sensitivity check comparing primary `[0.9×, 1.5×]` vs symmetric log-band `[0.80×, 1.25×]`. */
export function computeRegimeSensitivity(
  cohortWithAfterlife: readonly EnrichedRunOption[],
  loadedSeriesMap?: ReadonlyMap<string, MaybeValidatedSeries>,
  failedAfterlifeMap?: ReadonlyMap<string, string | UnavailableContinuationInfo>,
): {
  total: number;
  primary: { accelerating: number; nearLinear: number; decelerating: number };
  symmetric: { accelerating: number; nearLinear: number; decelerating: number };
  flagshipAccel: number | null;
} {
  const fig3 = computeFig3RegimeData(cohortWithAfterlife, loadedSeriesMap, failedAfterlifeMap);
  const primary = { accelerating: 0, nearLinear: 0, decelerating: 0 };
  const symmetric = { accelerating: 0, nearLinear: 0, decelerating: 0 };
  let flagshipAccel: number | null = null;
  for (const pt of fig3.plotted) {
    // R32 (Sol P1 #3): Match 3dp rounding precision with `classifyAfterlifeSeries` so `1.5004× -> 1.500×` classifies identically!
    const a = Math.round(pt.accel * 1000) / 1000;
    if (a > 1.5) primary.accelerating++;
    else if (a >= 0.9) primary.nearLinear++;
    else primary.decelerating++;

    if (a > 1.25) symmetric.accelerating++;
    else if (a >= 0.8) symmetric.nearLinear++;
    else symmetric.decelerating++;

    if (pt.run.name === "astra-castle-n20-01") flagshipAccel = a;
  }
  return { total: fig3.plotted.length, primary, symmetric, flagshipAccel };
}

/** Single-revision Dock Machine Chip badge resolver (NEVER prints stale catalog `519M` when fetched series disagrees or fails validation!). */
export function formatDockMachineChipBadge(
  run: Pick<
    RunOption,
    | "finalScore"
    | "afterlifeLastDay"
    | "afterlifeTargetDay"
    | "afterlifeLastScore"
    | "afterlifeEarlyGain"
    | "afterlifeLateGain"
    | "afterlifeAccel"
    | "afterlifeRegime"
    | "afterlifeStallVerified"
    | "isCommunityCity"
  >,
  loadedSeries?: MaybeValidatedSeries | null,
): { text: string; cls: string; lastDay: number | null; targetDay: number; isValid: boolean; stallVerified: boolean; isIncomplete: boolean } {
  const pub = resolvePublishedContinuationSummary(run, loadedSeries);
  if (!pub.isValid) {
    return { text: "Invalid", cls: "reg-stalled", lastDay: pub.lastDay, targetDay: pub.targetDay, isValid: false, stallVerified: false, isIncomplete: pub.isIncomplete };
  }
  if (pub.stallVerified) {
    const lbl = pub.regime === "reversal" ? "Reversal" : "Stalled";
    return { text: `${lbl} D${pub.lastDay ?? "?"}`, cls: "reg-stalled", lastDay: pub.lastDay, targetDay: pub.targetDay, isValid: true, stallVerified: true, isIncomplete: false };
  }
  if (pub.isIncomplete) {
    return { text: `Inc. D${pub.lastDay ?? "?"}`, cls: "reg-undef", lastDay: pub.lastDay, targetDay: pub.targetDay, isValid: true, stallVerified: false, isIncomplete: true };
  }
  if (pub.catalogMismatch) {
    const scoreTxt = pub.finalScore != null ? formatCompact(pub.finalScore) : "…";
    return { text: `${scoreTxt} · Mismatch`, cls: "reg-stalled", lastDay: pub.lastDay, targetDay: pub.targetDay, isValid: true, stallVerified: false, isIncomplete: false };
  }
  const regBadge = formatRegimeBadge(pub.regime, pub.lastDay);
  return {
    text: pub.finalScore != null ? formatCompact(pub.finalScore) : regBadge.label,
    cls: regBadge.cls,
    lastDay: pub.lastDay,
    targetDay: pub.targetDay,
    isValid: true,
    stallVerified: false,
    isIncomplete: false,
  };
}

/** Select representative runs for Figure 2 strictly from validated, non-conflicting continuations (NEVER plots catalogMismatch, invalid, or load-failed runs!). */
export function selectFig2RepresentativeRuns(
  cohortWithAfterlife: readonly EnrichedRunOption[],
  loadedSeriesMap?: ReadonlyMap<string, MaybeValidatedSeries>,
  failedAfterlifeMap?: ReadonlyMap<string, string | UnavailableContinuationInfo>,
): EnrichedRunOption[] {
  const picked = new Map<string, EnrichedRunOption>();
  const sorted = [...cohortWithAfterlife].sort((a, b) => {
    const pa = resolvePublishedContinuationSummary(a, loadedSeriesMap?.get(a.name), failedAfterlifeMap?.get(a.name));
    const pb = resolvePublishedContinuationSummary(b, loadedSeriesMap?.get(b.name), failedAfterlifeMap?.get(b.name));
    const completeA = !pa.loadFailed && !pa.isIncomplete && pa.isValid && !pa.catalogMismatch && pa.finalScore != null ? 1 : 0;
    const completeB = !pb.loadFailed && !pb.isIncomplete && pb.isValid && !pb.catalogMismatch && pb.finalScore != null ? 1 : 0;
    if (completeB !== completeA) return completeB - completeA;
    const scoreA = pa.finalScore ?? a.finalScore;
    const scoreB = pb.finalScore ?? b.finalScore;
    return scoreB - scoreA;
  });
  for (const r of sorted) {
    const pub = resolvePublishedContinuationSummary(r, loadedSeriesMap?.get(r.name), failedAfterlifeMap?.get(r.name));
    if (pub.loadFailed || !pub.isValid || pub.catalogMismatch || (!pub.stallVerified && pub.isIncomplete)) continue;
    if (!picked.has(`top:${r.modelName}`)) picked.set(`top:${r.modelName}`, r);
  }
  for (const r of cohortWithAfterlife) {
    const pub = resolvePublishedContinuationSummary(r, loadedSeriesMap?.get(r.name), failedAfterlifeMap?.get(r.name));
    if (!pub.loadFailed && pub.stallVerified && pub.isValid && !pub.catalogMismatch) {
      if (![...picked.values()].some((p) => p.id === r.id)) {
        picked.set(`stalled:${r.id}`, r);
      }
    }
  }
  return [...picked.values()];
}

/** Build one RFC 4180 escaped CSV row for Findings export strictly honoring single-revision continuation integrity, load failures & verified-stall rule. */
export function buildFindingsCsvRow(
  r: EnrichedRunOption,
  exclusionReason?: string,
  loadedSeries?: MaybeValidatedSeries | null,
  loadError?: UnavailableContinuationArg,
): string {
  const pub = resolvePublishedContinuationSummary(r, loadedSeries, loadError);
  const resolvedExclusion =
    exclusionReason !== undefined && exclusionReason !== ""
      ? exclusionReason
      : computePublicationExclusionReason(r, loadedSeries, loadError);
  return [
    escapeCsvCell(r.name),
    escapeCsvCell(r.labName, true),
    escapeCsvCell(r.modelName, true),
    escapeCsvCell(r.rawModel, true),
    escapeCsvCell(r.pinStatus ?? "unpinned"),
    escapeCsvCell(r.rulesSha ?? ""),
    r.agents ?? "",
    escapeCsvCell(r.seed ?? ""),
    r.days,
    Math.round(r.finalScore),
    r.agents ? Math.round(r.finalScore / r.agents) : "",
    pub.lastDay ?? "",
    pub.finalScore != null ? Math.round(pub.finalScore) : "",
    pub.earlyMeanGain != null ? pub.earlyMeanGain.toFixed(2) : "",
    pub.lateMeanGain != null ? pub.lateMeanGain.toFixed(2) : "",
    pub.accel != null ? pub.accel.toFixed(4) : "",
    escapeCsvCell(pub.exportRegime),
    pub.stallVerified ? "true" : "false",
    escapeCsvCell(resolvedExclusion),
  ].join(",");
}

/** Build one JSON run record for Findings export strictly honoring single-revision continuation integrity, load failures & verified-stall rule. */
export function buildFindingsJsonRecord(
  r: EnrichedRunOption,
  exclusionReason?: string,
  loadedSeries?: MaybeValidatedSeries | null,
  loadError?: UnavailableContinuationArg,
) {
  const pub = resolvePublishedContinuationSummary(r, loadedSeries, loadError);
  const resolvedExclusion =
    exclusionReason !== undefined && exclusionReason !== ""
      ? exclusionReason
      : computePublicationExclusionReason(r, loadedSeries, loadError);
  return {
    runName: r.name,
    lab: r.labName,
    model: r.modelName,
    rawModel: r.rawModel,
    pinStatus: r.pinStatus ?? "unpinned",
    rulesSha256: r.rulesSha ?? null,
    agents: r.agents ?? null,
    seed: r.seed ?? null,
    day100Score: r.finalScore,
    perAgentScore: r.agents ? r.finalScore / r.agents : null,
    afterlifeLastDay: pub.lastDay,
    afterlifeLastScore: pub.finalScore,
    afterlifeEarlyGain: pub.earlyMeanGain,
    afterlifeLateGain: pub.lateMeanGain,
    afterlifeAccel: pub.accel,
    afterlifeRegime: pub.exportRegime,
    afterlifeStallVerified: pub.stallVerified,
    afterlife_stall_verified: pub.stallVerified,
    catalogMismatch: pub.catalogMismatch,
    exclusionReason: resolvedExclusion || null,
  };
}

/** Format truthful board-post observation/publication date label (NEVER claims "Updated Day 100" for retained historical posts!). */
export function formatBoardPostDateLabel(post: Pick<AgentBoardPost, "day" | "updatedToday">): string {
  return post.updatedToday ? `Published Day ${post.day}` : `Active on Day ${post.day}`;
}

/** Build full plain-text run provenance summary for one-click research copy. */
export function buildFullProvenanceText(opts: {
  runName: string;
  title: string;
  labName: string;
  rawModel: string;
  agents: number;
  days: number;
  seed?: string;
  pinStatus?: string;
  pinId?: string;
  rulesSha?: string;
  fingerprint?: string;
  day: number;
  score: number;
  /** Authoritative Day 100 baseline score (used to verify continuation baseline even when copying provenance from an earlier Act I day like Day 68!). */
  day100Score?: number;
  afterlifeLastDay?: number | null;
  afterlifeLastScore?: number;
  afterlifeRegime?: AfterlifeRegime;
  afterlifeStallVerified?: boolean;
  afterlifeSeries?: MaybeValidatedSeries | null;
  afterlifeUnavailable?: UnavailableContinuationArg;
  url?: string;
}): string {
  // R34/R35 (Opus P2 #1 + Sol P2 #1): NEVER fall back to a mid-run Act I score (e.g. Day 68 `614k`) as the Day 100 baseline!
  const authD100Score = resolveAuthoritativeDay100Score(opts.day100Score, opts.day, opts.days, opts.score);
  const baselineUnverified = authD100Score === undefined;
  const pub = resolvePublishedContinuationSummary(
    {
      finalScore: authD100Score,
      afterlifeLastDay: opts.afterlifeLastDay,
      afterlifeLastScore: opts.afterlifeLastScore,
      afterlifeRegime: opts.afterlifeRegime,
      afterlifeStallVerified: opts.afterlifeStallVerified,
    },
    opts.afterlifeSeries,
    opts.afterlifeUnavailable,
  );
  const mismatchTag = pub.catalogMismatch ? " · Catalog Mismatch" : "";
  const unverifiedNote = baselineUnverified && opts.afterlifeSeries ? " (Day 100 baseline unverified · catalog unavailable)" : "";
  const afterlifeLine = pub.loadFailed
    ? pub.unavailableKind === "missing"
      ? `Afterlife: Missing (HTTP 404 · endpoint withheld)`
      : `Afterlife: Unavailable (Load failed · endpoint withheld)`
    : pub.hasContinuation
      ? pub.isIncomplete && pub.finalScore == null
        ? `Afterlife: Incomplete · Last recorded D${pub.lastDay ?? "?"} (D${pub.targetDay} metrics withheld)${mismatchTag}${unverifiedNote}`
        : !pub.isValid
          ? `Afterlife: Invalid (${formatValidationReason(opts.afterlifeSeries?.malformedReason)}) (D${pub.targetDay} metrics withheld)${mismatchTag}${unverifiedNote}`
          : pub.finalScore != null
            ? `Afterlife D${pub.lastDay ?? pub.targetDay}: ${Math.round(pub.finalScore).toLocaleString("en-US")} (${formatRegimeBadge(pub.regime, pub.lastDay).label})${mismatchTag}${unverifiedNote}`
            : null
      : null;
  const protoSuffix = formatProtocolContinuationSuffix(pub, "->");
  return [
    `Project ERiDU ${VERSION} · Run Provenance`,
    `Run ID: ${opts.runName} (${opts.title})`,
    `Lab / Model: ${opts.labName} · ${opts.rawModel}`,
    `Model Pin: ${opts.pinStatus === "verified" ? `Verified (${opts.pinId ?? "pinned"})` : "Unpinned (live alias · provider returned no immutable digest)"}`,
    `Protocol: ${opts.agents} ${opts.agents === 1 ? "agent" : "agents"} · ${opts.days}d Swarm${protoSuffix ? `${protoSuffix} (0 LLM calls)` : ""}`,
    `Seed: ${opts.seed ?? "default"}`,
    ...(opts.rulesSha ? [`Rules SHA-256: ${opts.rulesSha}`] : []),
    ...(opts.fingerprint ? [`Fingerprint: ${opts.fingerprint}`] : []),
    `Observed Day ${opts.day} Score: ${Math.round(opts.score).toLocaleString("en-US")}`,
    ...(afterlifeLine ? [afterlifeLine] : []),
    ...(opts.url ? [`URL: ${opts.url}`] : []),
  ].join("\n");
}

/** Build a canonical shareable deep-link URL preserving city/run, era/act, day, view/lens, panel, seat/agent, zoom, split & Sumer-Steampunk craft params. */
export function buildDeepLinkUrl(
  baseOriginPath: string,
  params: {
    run: string;
    city?: string | null;
    era?: ObservatoryEra;
    act?: 1 | 2;
    day?: number;
    view?: InfoView;
    lens?: InfoView;
    panel?: ObservatoryPanel;
    agent?: string | null;
    seat?: string | null;
    zoom?: ZoomTier | "skyline";
    split?: boolean;
    style?: ArchitecturalStyleId;
    road?: RoadAppearanceId;
    lvl?: number | null;
    rival?: string | null;
    prod?: boolean;
    keepPrototype?: boolean;
  },
): string {
  const sp = new URLSearchParams();
  if (params.keepPrototype) sp.set("prototype", "1");
  const cleanCity = (params.city ?? "").trim();
  const isCityMode = Boolean(cleanCity);
  if (isCityMode) {
    sp.set("city", cleanCity);
  } else if (params.run && params.run !== "auto") {
    sp.set("run", params.run);
  }
  const effectiveAct: 1 | 2 = params.act ?? (params.era === "machine" ? 2 : 1);
  if (isCityMode) {
    if (params.day && params.day > 0) sp.set("day", String(params.day));
    if (effectiveAct === 2) sp.set("act", "2");
  } else {
    if (effectiveAct === 2) sp.set("era", "machine");
    if (params.day && params.day > 0) sp.set("day", String(params.day));
  }
  const lens = params.lens ?? params.view;
  if (lens && lens !== "city") sp.set(isCityMode ? "view" : "lens", lens);
  if (params.panel && params.panel !== "none") sp.set("panel", params.panel);
  const targetSeat = params.seat ?? params.agent;
  if (targetSeat) sp.set(isCityMode ? "seat" : "agent", targetSeat);
  if (params.zoom && params.zoom !== "district") sp.set("zoom", params.zoom);
  if (params.split) sp.set("split", "1");
  if (params.style && params.style !== DEFAULT_ARCHITECTURAL_STYLE) sp.set("style", params.style);
  if (params.road && params.road !== DEFAULT_ROAD_APPEARANCE) sp.set("road", params.road);
  if (params.lvl != null && Number.isFinite(params.lvl)) {
    const clamped = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(params.lvl)));
    sp.set("lvl", String(clamped));
  }
  if (params.prod) sp.set("prod", "1");
  const cleanRival = (params.rival ?? "").trim();
  if (cleanRival) sp.set("rival", cleanRival);
  const qs = sp.toString();
  return qs ? `${baseOriginPath}?${qs}` : baseOriginPath;
}

/** Parse canonical panel, Act II era, Production Stage & Rival Comparison overrides from URL query. */
export function initialPanelAndEraFromSearch(search: string): {
  panel: ObservatoryPanel;
  era: ObservatoryEra;
  machineDay: number | null;
  skylineZoom?: boolean;
  productionOpen?: boolean;
  rivalParam?: string;
} {
  const p = new URLSearchParams(search);
  const rawPanel = (p.get("panel") ?? "").trim().toLowerCase();
  const rawView = (p.get("view") ?? "").trim().toLowerCase();
  let panel: ObservatoryPanel = "none";
  if (rawPanel === "findings" || rawPanel === "economy" || rawPanel === "archive") {
    panel = rawPanel;
  } else if (rawView === "findings" || rawView === "economy" || rawView === "archive") {
    panel = rawView;
  }
  const rawEra = (p.get("era") ?? "").trim().toLowerCase();
  const rawAct = (p.get("act") ?? "").trim();
  const hasCity = Boolean(p.get("city"));
  const rawDay = p.get("day");
  const dayNum = rawDay !== null && Number.isFinite(Number(rawDay)) ? Math.floor(Number(rawDay)) : null;
  const era: ObservatoryEra =
    rawEra === "machine" || rawAct === "2" || (!hasCity && rawAct !== "1" && rawEra !== "swarm" && dayNum !== null && dayNum > 100)
      ? "machine"
      : "swarm";
  const machineDay = era === "machine" ? Math.max(101, dayNum ?? 250) : null;
  const skylineZoom = (p.get("zoom") ?? "").trim().toLowerCase() === "skyline";
  const rawProd = (p.get("prod") ?? "").trim().toLowerCase();
  const productionOpen = rawProd === "1" || rawProd === "true";
  const rivalParam = (p.get("rival") ?? "").trim();
  return {
    panel,
    era,
    machineDay,
    ...(skylineZoom ? { skylineZoom: true } : {}),
    ...(productionOpen ? { productionOpen: true } : {}),
    ...(rivalParam ? { rivalParam } : {}),
  };
}

/** Human compass direction from axial hex coordinates (e.g. (-1, 0) -> "W District · (-1, 0)"). */
export function formatDistrictCompass(q: number, r: number): string {
  if (q === 0 && r === 0) return "Central Plaza · (0, 0)";
  const x = q + r * 0.5;
  const y = r * 0.866;
  const angle = Math.atan2(y, x);
  const dirs = ["E", "SE", "S", "SW", "W", "NW", "N", "NE"] as const;
  const idx = ((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8;
  return `${dirs[idx]} District · (${q}, ${r})`;
}

/** Translate a compiled policy record into a crisp, strictly faithful plain-English summary (no invented conditions). */
export function plainEnglishPolicySummary(policy: PolicyRecord): string {
  const realActs = cleanPolicyActions(policy.actions);
  const verbs = new Set(realActs.map((a) => a.verb.toLowerCase()));
  const rawDo = (policy.doText ?? "").trim();
  const rawWhen = (policy.whenText ?? "").trim();
  const rawLower = `${rawDo} ${rawWhen}`.toLowerCase();
  const goods = [...new Set(realActs.map((a) => a.good).filter((g): g is string => !!g))];
  const roles = [...new Set(realActs.map((a) => a.targetRole).filter((r): r is BuildingRole => !!r))];
  const goodTxt = goods.slice(0, 2).join(" & ");
  const roleTxt = roles.slice(0, 2).join(" & ");
  const nameNice = humanizePolicyName(policy.name);

  if (verbs.has("priority") || /\bpriority\b/.test(rawLower)) {
    return roleTxt ? `Prioritizes staffing for ${roleTxt}` : `Prioritizes staffing order across district buildings`;
  }
  if (verbs.has("list") || /\blist\s+[a-z]+\s+at\b/.test(rawLower)) {
    const listedGood = goodTxt || (/\blist\s+([a-z]+)/.exec(rawLower)?.[1] ?? "goods");
    const priceMatch = /\bat\s+(\d+(?:\.\d+)?)/.exec(rawLower);
    const fmtCoin = (s: string) => {
      const n = Number(s);
      return Number.isFinite(n) ? n.toLocaleString("en-US") : s;
    };
    return priceMatch
      ? `Lists ${listedGood} on the market at ${fmtCoin(priceMatch[1]!)} coin`
      : `Lists ${listedGood} on the market`;
  }
  if (verbs.has("deliver") || verbs.has("fill")) {
    // Extract exact monument/order target + goods + concise condition so Finish Great House vs Finish Watchtower are NEVER generic duplicates!
    const textGoods = [...`${rawDo} ${nameNice}`.toLowerCase().matchAll(/\b(grain|bread|bricks?|clay|timber|wood|furniture|flax|cloth|wine|coin)\b/g)]
      .map((m) => m[1]!)
      .filter((v, i, arr) => arr.indexOf(v) === i);
    const deliverGoodTxt = goodTxt || textGoods.slice(0, 2).join(" & ") || "materials";
    const monRx = /\b(great[\s_-]+house|watchtower|grand[\s_-]+market|granary|lighthouse|library|cathedral|monument|aqueduct|basilica|bridge|harbor|castle[\s_-]+l?\d+)\b/i;
    const monMatch = monRx.exec(rawDo) ?? monRx.exec(nameNice) ?? monRx.exec(rawWhen);
    const monLabel = monMatch ? humanizePolicyName(monMatch[1]!) : null;
    const orderMatch = /\border\s*#?(\d+|[a-z0-9_-]+)/i.exec(rawDo) ?? /\b(o\d+)\b/i.exec(rawDo);
    const targetPhrase = monLabel
      ? `to finish ${monLabel}`
      : orderMatch
        ? `for Castle order ${orderMatch[1]}`
        : "to the Castle";
    const cleanCond = rawWhen
      ? humanizeIdentifier(rawWhen)
          .replace(/\b(\d{4,})\s+coin\b/gi, (_, num: string) => `${Number(num).toLocaleString("en-US")} coin`)
          .replace(/\s+/g, " ")
          .trim()
      : "";
    const condSuffix = !cleanCond || /^always$/i.test(cleanCond)
      ? ""
      : ` (when ${cleanCond.length > 42 ? `${cleanCond.slice(0, 39)}…` : cleanCond})`;
    return `Delivers ${deliverGoodTxt} ${targetPhrase}${condSuffix}`;
  }
  if (verbs.has("sell")) {
    return `Exports ${goodTxt || "goods"} through Harbor traders`;
  }
  if (verbs.has("take") && !verbs.has("give")) {
    return `Sources ${goodTxt || "inputs"} from market or neighbor`;
  }
  if (verbs.has("give") || verbs.has("take")) {
    const peers = [...new Set(realActs.map((a) => a.targetSeat).filter((s): s is string => !!s && s !== "castle" && s !== "harbor" && s !== policy.seat))];
    const peerTxt = peers.length ? ` with ${peers.slice(0, 2).map(agentName).join(", ")}` : "";
    return `Transfers ${goodTxt || "supplies"}${peerTxt}`;
  }
  if (verbs.has("build") || verbs.has("upgrade")) {
    const actionLabel = verbs.has("build") && verbs.has("upgrade") ? "Builds & upgrades" : verbs.has("upgrade") ? "Upgrades" : "Builds";
    // Differentiate exact target structure (e.g. Finish Great House vs Finish Watchtower) cleanly!
    const specificTarget = roleTxt
      || (/\b(great house|watchtower|guild hall|clay pit|flax field|bakery|weavery|joinery|winery|woodlot|kiln|farm|house)\b/i.exec(`${rawDo} ${nameNice}`)?.[1]?.toLowerCase() ?? "");
    return `${actionLabel} ${specificTarget || "district structures"}`;
  }
  if (policy.outwardBroadcasts.length > 0) {
    return `Broadcasts status update to neighboring districts`;
  }
  if (verbs.has("sleep") || verbs.has("wake")) {
    return `Manages agent sleep/wake schedule`;
  }
  const cleanDo = humanizeIdentifier(rawDo || rawWhen || nameNice || "Automated district rule");
  return cleanDo.length > 96 ? `${cleanDo.slice(0, 93)}…` : cleanDo;
}

const RULER_PORTRAIT_SRC = {
  sovereign: resolvePublicUrl("/brand/rulers/sovereign.png"),
  merchant: resolvePublicUrl("/brand/rulers/merchant.png"),
  vintner: resolvePublicUrl("/brand/rulers/vintner.png"),
  artisan: resolvePublicUrl("/brand/rulers/artisan.png"),
  weaver: resolvePublicUrl("/brand/rulers/weaver.png"),
  mason: resolvePublicUrl("/brand/rulers/mason.png"),
} as const;

/** Map an agent's dominant industry/archetype to its distinct painterly Guildmaster portrait (all 6 portraits). */
export function rulerPortraitForAgent(
  agent: Pick<AgentDistrictData, "archetype" | "specialization" | "rankTitle" | "roles" | "guildHallCount" | "totalBuildings">,
): { src: string; roleLabel: string } {
  const probe = `${agent.archetype ?? ""} ${agent.specialization ?? ""} ${agent.rankTitle ?? ""}`.toLowerCase();
  if (probe.includes("vintner") || probe.includes("wine")) {
    return { src: RULER_PORTRAIT_SRC.vintner, roleLabel: "Master Vintner" };
  }
  if (probe.includes("weaver") || probe.includes("cloth") || probe.includes("flax") || probe.includes("textile")) {
    return { src: RULER_PORTRAIT_SRC.weaver, roleLabel: "Silk Guildmistress" };
  }
  if (probe.includes("mason") || probe.includes("brick") || probe.includes("kiln") || probe.includes("clay") || probe.includes("quarry")) {
    return { src: RULER_PORTRAIT_SRC.mason, roleLabel: "Master Mason" };
  }
  if (probe.includes("baker") || probe.includes("grain") || probe.includes("farm") || probe.includes("merchant") || probe.includes("trade")) {
    return { src: RULER_PORTRAIT_SRC.merchant, roleLabel: "Grain & Trade Steward" };
  }
  if (probe.includes("joiner") || probe.includes("timber") || probe.includes("wood") || probe.includes("furniture")) {
    return { src: RULER_PORTRAIT_SRC.artisan, roleLabel: "Master Joiner" };
  }
  if (probe.includes("sovereign") || probe.includes("grand guildmaster") || agent.totalBuildings >= 1000) {
    return { src: RULER_PORTRAIT_SRC.sovereign, roleLabel: "Sovereign Guildmaster" };
  }
  return { src: RULER_PORTRAIT_SRC.artisan, roleLabel: "Master Artisan" };
}












export function zoomTierLabel(zoom: ZoomTier): string {
  return ZOOMS.find((z) => z.id === zoom)?.lodLabel ?? "District";
}



/** Pure helper summarizing a policy's Inward / Outward / Action circuit footprint for 1-second scanning. */
export function policyCircuitBadges(policy: PolicyRecord): {
  inCount: number;
  crossIn: boolean;
  outCount: number;
  crossOut: boolean;
  actCount: number;
  crossAct: boolean;
} {
  const realActions = cleanPolicyActions(policy.actions);
  const inCount = policy.inwardSignals.length;
  const crossIn = policy.inwardSignals.some((s) => s.ownerSeat !== policy.seat);
  const outCount = policy.outwardBroadcasts.length;
  const crossOut = policy.outwardBroadcasts.some((b) => b.targetSeats.some((t) => t !== policy.seat));
  const actCount = realActions.length;
  const crossAct = realActions.some((a) => !!a.targetSeat && a.targetSeat !== policy.seat);
  return { inCount, crossIn, outCount, crossOut, actCount, crossAct };
}

/** Filter an agent's ordered policies by the Cities: Skylines policy drawer tab. */
export function filterPoliciesByTab(policies: readonly PolicyRecord[], tab: PolicyFilterTab): PolicyRecord[] {
  if (tab === "all") return [...policies];
  if (tab === "active") return policies.filter((p) => p.firedToday > 0 || p.outcomeToday === "applied" || p.outcomeToday === "partial");
  if (tab === "refused") return policies.filter((p) => p.refusedToday > 0 || p.outcomeToday === "refused");
  if (tab === "imported") return policies.filter((p) => !!p.importRef);
  return policies.filter((p) => {
    const cb = policyCircuitBadges(p);
    return cb.crossIn || cb.crossOut || cb.crossAct;
  });
}




/** Aggregate 4-zone building mix across an entire settlement of agents. */
export function settlementBuildingMix(agents: readonly AgentDistrictData[]): ZoneSummary[] {
  const acc: Record<RoleZone, { count: number; levelSum: number }> = {
    core: { count: 0, levelSum: 0 },
    workshop: { count: 0, levelSum: 0 },
    extractor: { count: 0, levelSum: 0 },
    guild: { count: 0, levelSum: 0 },
  };
  for (const agent of agents) {
    for (const role of BUILDING_ROLES) {
      const agg = agent.roles?.[role];
      if (!agg || agg.count <= 0) continue;
      const z = ROLE_ZONE[role];
      acc[z].count += agg.count;
      acc[z].levelSum += agg.count * Math.max(1, agg.maxLevel);
    }
  }
  return ZONE_META.map((m) => {
    const row = acc[m.zone];
    return {
      zone: m.zone,
      label: m.label,
      color: m.color,
      count: row.count,
      avgLevel: row.count > 0 ? row.levelSum / row.count : 0,
      maxCap: m.maxCap,
    };
  });
}

/** Filter cart trips and compute commodity pie slices + policy automation percentage. */
export function commodityMixOf(carts: readonly CartTrip[], filter: CartFilterMode): {
  filtered: CartTrip[];
  slices: PieSlice[];
  totalQty: number;
  policyPct: number;
} {
  const filtered = filter === "all" ? [...carts] : carts.filter((c) => c.by === filter);
  const byGood = new Map<string, number>();
  let totalQty = 0;
  for (const c of filtered) {
    byGood.set(c.good, (byGood.get(c.good) ?? 0) + c.qty);
    totalQty += c.qty;
  }
  const slices: PieSlice[] = [...byGood.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([good, value]) => ({ label: good, value, color: commodityColor(good) }));
  const policyCount = carts.filter((c) => c.by === "policy").length;
  const policyPct = carts.length > 0 ? Math.round((policyCount / carts.length) * 100) : 0;
  return { filtered, slices, totalQty, policyPct };
}


/** Pure HUD safe-zone predicate so floating nameplates never clip off viewport edges or peek behind HUD rails, legends, drawers, or Split seam. */
export function isLabelInHudSafeZone(
  label: Pick<ProjectedLabel, "x" | "y" | "visible">,
  vw: number,
  vh: number,
  opts: {
    hasLegend: boolean;
    hasInspector: boolean;
    hasModal?: boolean;
    leftRailWidth?: number;
    hasSideDrawer?: boolean;
    splitDividerX?: number;
    legendWidth?: number;
    legendHeight?: number;
  },
): boolean {
  if (!label.visible || opts.hasModal) return false;
  const railRight = opts.leftRailWidth ?? 108;
  // Keep centered nameplates strictly >= 18px inside left/right viewport edges (half-width ~46px -> 64px margin)
  if (label.x < 64 || label.x > vw - 64) return false;
  if (label.x < railRight + 54 && label.y < vh - 100) return false; // Left ERiDU v11 rail
  if (opts.hasSideDrawer && label.x < railRight + 362 + 56) return false; // Left Agents / Feed drawer
  if (opts.hasLegend && label.x < railRight + (opts.legendWidth ?? 330) + 56 && label.y < (opts.legendHeight ?? 475) + 26) {
    return false; // Top-left Info-View Legend card
  }
  if (opts.hasInspector && label.x > vw - 404 - 108) return false; // Right Inspector / MMORPG Character Card
  if (!opts.hasInspector && label.x > vw - 360 && label.y < 126) return false; // Top-right City Craft / Studio / Share pill
  if (opts.splitDividerX !== undefined && Math.abs(label.x - opts.splitDividerX) < 58) return false; // Split Compare vertical seam
  if (label.y > vh - 108 || label.y < 26) return false; // Bottom two-row Replay Deck & top edge
  return true;
}


export type HomeBuildingKind = NonNullable<AgentDistrictData["homeBuildingKind"]>;

/** Derive an agent's actual home building display name & silhouette tier from real adapter data or role counts. */
export function deriveHomeBuildingFromRoles(
  agent: Pick<AgentDistrictData, "homeBuildingName" | "homeBuildingKind" | "roles" | "totalBuildings" | "guildHallCount" | "maxHouseLevel">,
): { name: string; kind: HomeBuildingKind } {
  const gh = agent.roles?.["guild hall"];
  const ghLevel = Math.max(1, gh?.maxLevel ?? 1);
  const hasGuildHall = agent.guildHallCount > 0 || (!!gh && gh.count > 0);
  if (agent.homeBuildingName && agent.homeBuildingKind) {
    if (agent.homeBuildingKind === "house" && hasGuildHall) {
      return { name: `Guild Hall L${ghLevel}`, kind: "guild" };
    }
    return { name: agent.homeBuildingName, kind: agent.homeBuildingKind };
  }
  if (agent.totalBuildings >= 1000) return { name: "Sovereign Ziggurat", kind: "ziggurat" };
  if (agent.totalBuildings >= 250 || (gh && gh.count >= 10)) return { name: `Grand Guild Basilica L${ghLevel}`, kind: "citadel" };
  if (agent.totalBuildings >= 60) return { name: `Grand Insula Quarter L${Math.max(1, agent.maxHouseLevel)}`, kind: "mega" };
  if (hasGuildHall) return { name: `Guild Hall L${ghLevel}`, kind: "guild" };
  return { name: `Townhouse L${Math.max(1, agent.maxHouseLevel)}`, kind: "house" };
}

export interface SocialFeedEntry {
  key: string;
  messageId?: string;
  kind: "post" | "chat";
  day: number;
  isToday: boolean;
  seat: string;
  displayName: string;
  colorCss: string;
  text: string;
  version?: number;
  readers?: string[];
  toSeats?: string[];
  broadcast?: boolean;
  byPolicy?: boolean;
  delivery?: Record<string, string>;
}

/** Build a unified reverse-chronological feed of real Board Posts & Agent Chat Messages/Broadcasts. */
export function buildSocialFeed(
  frame: Pick<ResearchDayFrame, "day" | "agents" | "boardPosts" | "messages"> | null,
  filter: SocialFeedFilter = "all",
  query = "",
): SocialFeedEntry[] {
  if (!frame) return [];
  const colorBySeat = new Map<string, string>();
  const nameBySeat = new Map<string, string>();
  for (const a of frame.agents) {
    colorBySeat.set(a.seat, getAgentColorIdentity(a.seat,a.index).baseHex);
    nameBySeat.set(a.seat, a.displayName);
  }
  const entries: SocialFeedEntry[] = [];

  if (filter !== "chat") {
    const posts: AgentBoardPost[] = frame.boardPosts && frame.boardPosts.length > 0
      ? frame.boardPosts
      : frame.agents.map((a) => a.boardPost).filter((p): p is AgentBoardPost => !!p && !!p.text.trim());
    for (const p of posts) {
      if (!p.text.trim()) continue;
      // Strictly treat a board post as "today" ONLY when `post_published` fired on `frame.day` (`updatedToday === true`)!
      const isToday = p.updatedToday === true;
      if (filter === "today" && !isToday) continue;
      entries.push({
        key: `post:${p.seat}:v${p.version}`,
        kind: "post",
        day: p.day,
        isToday,
        seat: p.seat,
        displayName: p.displayName || nameBySeat.get(p.seat) || agentName(p.seat),
        colorCss: colorBySeat.get(p.seat) ?? "#38bdf8",
        text: p.text,
        version: p.version,
        readers: p.readers ?? [],
      });
    }
  }

  if (filter !== "posts") {
    const msgs: AgentChatMessage[] = frame.messages ?? [];
    for (const m of msgs) {
      if (!m.text.trim()) continue;
      const isToday = m.day === frame.day;
      if (filter === "today" && !isToday) continue;
      entries.push({
        key: `msg:${m.id}`,
        messageId: m.id,
        kind: "chat",
        day: m.day,
        isToday,
        seat: m.from,
        displayName: nameBySeat.get(m.from) || agentName(m.from),
        colorCss: colorBySeat.get(m.from) ?? "#38bdf8",
        text: m.text,
        toSeats: m.to ?? [],
        broadcast: m.broadcast,
        byPolicy: m.byPolicy,
        delivery: m.delivery ?? {},
      });
    }
  }

  const q = query.trim().toLowerCase();
  const filtered = q
    ? entries.filter((e) =>
      e.displayName.toLowerCase().includes(q)
      || e.seat.toLowerCase().includes(q)
      || e.text.toLowerCase().includes(q)
      || (e.toSeats ?? []).some((s) => agentName(s).toLowerCase().includes(q)),
    )
    : entries;

  return filtered.sort((a, b) => {
    if (b.day !== a.day) return b.day - a.day;
    if (a.isToday !== b.isToday) return a.isToday ? -1 : 1;
    if (a.kind !== b.kind) return a.kind === "chat" ? -1 : 1;
    return a.displayName.localeCompare(b.displayName);
  });
}

/** Prune overhead 3D speech bubbles against HUD safe zones, Split seam, and greedy screen-space boxes so zero bubbles overlap. */
export function filterSpeechBubbles(
  bubbles: readonly SpeechBubbleAnchor[],
  vw: number,
  vh: number,
  opts: {
    hasLegend: boolean;
    hasInspector: boolean;
    hasModal?: boolean;
    leftRailWidth?: number;
    hasSideDrawer?: boolean;
    splitDividerX?: number;
    maxCount?: number;
  },
): SpeechBubbleAnchor[] {
  if (opts.hasModal || !bubbles.length) return [];
  const limit = opts.maxCount ?? 7;
  const railRight = opts.leftRailWidth ?? 108;
  const minX = (opts.hasSideDrawer ? railRight + 370 : railRight + 14) + 86;
  const maxX = (opts.hasInspector ? vw - 410 : vw - 16) - 86;
  const minY = 74;
  const maxY = vh - 118;

  const sorted = [...bubbles].filter((b) => b.visible && !!b.text.trim()).sort((a, b) => {
    if (a.isToday !== b.isToday) return a.isToday ? -1 : 1;
    if (b.day !== a.day) return b.day - a.day;
    return b.moreCount - a.moreCount;
  });

  const placed: Array<{ b: SpeechBubbleAnchor; x0: number; y0: number; x1: number; y1: number }> = [];
  const bw = 192;
  const bh = 64;
  for (const b of sorted) {
    if (placed.length >= limit) break;
    if (b.x < minX || b.x > maxX || b.y < minY || b.y > maxY) continue;
    if (opts.splitDividerX !== undefined && Math.abs(b.x - opts.splitDividerX) < bw * 0.5 + 12) continue;
    if (opts.hasLegend && !opts.hasSideDrawer && b.x < railRight + 365 + bw * 0.5 && b.y < 375) continue;
    const x0 = b.x - bw * 0.5;
    const x1 = b.x + bw * 0.5;
    const y0 = b.y - bh;
    const y1 = b.y;
    const collides = placed.some((p) => !(x1 + 8 < p.x0 || x0 - 8 > p.x1 || y1 + 8 < p.y0 || y0 - 8 > p.y1));
    if (collides) continue;
    placed.push({ b, x0, y0, x1, y1 });
  }
  return placed.map((p) => p.b);
}

/** Count active Signals & Cross-Agent Sensing layers cleanly from a ResearchDayFrame. */
export function signalLayerCounts(frame: Pick<ResearchDayFrame, "signalEdges" | "agents"> | null): {
  totalEdges: number;
  activeEdges: number;
  direct: number;
  market: number;
  orders: number;
  traders: number;
  broken: number;
  selfBeacons: number;
} {
  if (!frame) return { totalEdges: 0, activeEdges: 0, direct: 0, market: 0, orders: 0, traders: 0, broken: 0, selfBeacons: 0 };
  let activeEdges = 0, direct = 0, market = 0, orders = 0, traders = 0, broken = 0;
  for (const e of frame.signalEdges) {
    if (e.activeToday) activeEdges++;
    if (e.broken) broken++;
    const k: SignalEdgeKind = e.kind ?? "signal";
    if (k === "signal" || k === "import") direct++;
    else if (k === "market") market++;
    else if (k === "order") orders++;
    else if (k === "trader") traders++;
  }
  const selfBeacons = frame.agents.reduce((sum, a) => sum + (a.signals?.length ?? 0), 0);
  return { totalEdges: frame.signalEdges.length, activeEdges, direct, market, orders, traders, broken, selfBeacons };
}


/** Resolve the exact focus target ID represented by an overhead Speech Bubble anchor (message ID for chat, `board:<seat>` for Board posts). */
export function findMessageIdForBubble(
  frame: Pick<ResearchDayFrame, "messages"> | null,
  bubble: Pick<SpeechBubbleAnchor, "seat" | "day" | "kind" | "text">,
): string | null {
  if (bubble.kind === "post") return `board:${bubble.seat}`;
  if (!frame?.messages?.length) return null;
  const snippet = cleanEllipsis(bubble.text).replace(/[…]+$/g, "").trim().toLowerCase();
  const prefix = snippet.slice(0, Math.min(36, snippet.length));
  const candidates = frame.messages.filter((m) => m.from === bubble.seat && m.day === bubble.day);
  if (prefix) {
    const exact = candidates.find((m) => m.text.trim().toLowerCase().startsWith(prefix));
    if (exact) return exact.id;
    const partial = candidates.find((m) => m.text.trim().toLowerCase().includes(prefix.slice(0, 18)));
    if (partial) return partial.id;
  }
  return candidates[0]?.id ?? null;
}


/** Map a normalized timeline scrub ratio [0..1] onto a valid 1-based simulation day [1..totalDays]. */
export function dayFromScrubRatio(ratio: number, totalDays: number): number {
  const maxDay = Math.max(1, Math.floor(Number.isFinite(totalDays) ? totalDays : 1));
  const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
  if (maxDay <= 1) return 1;
  return 1 + Math.round(clamped * (maxDay - 1));
}

/** Clamp draggable Split Compare / Curtain divider ratio cleanly across full viewport [0, 1] (default 0.5). */
export function clampSplitRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return 0.5;
  return Math.max(0, Math.min(1, ratio));
}


export interface SelectedCartResolution {
  cart: CartTrip;
  status: SelectedCartStatus;
  dayCaptured: number;
}

/** Parse day prefix from day-qualified shipment IDs (e.g. "d71-cart-25" -> 71). */
function dispatchDayOfId(id: string): number | null {
  const m = /^d(\d+)-/i.exec(id);
  return m ? Number(m[1]) : null;
}

/** Resolve selected cart stably across day advances using strict day-qualified dispatchId matching. */
export function resolveSelectedCartState(
  selectedCartId: string | null,
  frame: Pick<ResearchDayFrame, "day" | "carts"> | null,
  snapshot: { cart: CartTrip; dayCaptured: number } | null,
  inFlight = false,
): SelectedCartResolution | null {
  if (!selectedCartId) return null;
  const expectedDay = dispatchDayOfId(selectedCartId);
  const frameMatchesDay = expectedDay === null || (frame !== null && frame.day === expectedDay);
  const live = frameMatchesDay ? (frame?.carts.find((c) => c.id === selectedCartId) ?? null) : null;
  if (live) {
    return { cart: live, status: "active", dayCaptured: expectedDay ?? frame!.day };
  }
  if (snapshot && snapshot.cart.id === selectedCartId) {
    return {
      cart: snapshot.cart,
      status: inFlight ? "in_transit" : "completed",
      dayCaptured: expectedDay ?? snapshot.dayCaptured,
    };
  }
  return null;
}





/** Parse clean URL overrides for deep links & public sharing (`?run=...&era=machine&day=...&lens=...&panel=...&agent=...`). */
export function isMaxShowcaseParam(raw: string | null | undefined): boolean {
  const clean = (raw ?? "").trim().toLowerCase();
  return clean === "max-eridu" || clean === CLASSIC_MAXED_CITY_ID || clean.startsWith("max-") || clean.startsWith("synthetic:max-");
}

export function initialObservatoryStateFromSearch(search: string): ObservatoryState {
  const p = new URLSearchParams(search);
  const next: ObservatoryState = { ...DEFAULT_OBSERVATORY_STATE };
  const cityParam = (p.get("city") ?? "").trim();
  const src = p.get("run") ?? p.get("source") ?? p.get("sourceId");
  const isImperialParam = (raw: string | null | undefined) => { const c = (raw ?? "").trim().toLowerCase(); return c === "imperial-monuments-showcase" || c === IMPERIAL_MONUMENTS_SHOWCASE_ID; };
  const isMaxShowcase = isMaxShowcaseParam(cityParam) || isMaxShowcaseParam(src) || isImperialParam(cityParam) || isImperialParam(src);
  if (cityParam) {
    if (isImperialParam(cityParam)) next.sourceId = IMPERIAL_MONUMENTS_SHOWCASE_ID;
    else if (isMaxShowcaseParam(cityParam)) next.sourceId = CLASSIC_MAXED_CITY_ID;
    else next.sourceId = cityParam.startsWith("cities/") ? cityParam : `cities/${cityParam}`;
  } else if (src && src.trim()) {
    const clean = src.trim();
    const synthNum = /^synthetic:(\d+)$/i.exec(clean);
    if (synthNum) next.sourceId = `synthetic:n${synthNum[1]}`;
    else if (isImperialParam(clean)) next.sourceId = IMPERIAL_MONUMENTS_SHOWCASE_ID;
    else if (isMaxShowcaseParam(clean)) next.sourceId = CLASSIC_MAXED_CITY_ID;
    else next.sourceId = clean.includes("/") || clean.startsWith("synthetic:") ? clean : `runs/${clean}/export`;
  }
  const day = p.get("day");
  const rawEraParam = (p.get("era") ?? "").trim().toLowerCase();
  const rawActParam = (p.get("act") ?? "").trim();
  if (day !== null && Number.isFinite(Number(day)) && Number(day) >= 0) {
    const parsedDay = Math.floor(Number(day));
    // Only clamp Act I day to 100 for classic E11 Machine Era deep links (NEVER clamp 160/200+ day Open Eridu community cities!)
    const isClassicMachineDay = !cityParam && rawActParam !== "1" && rawEraParam !== "swarm" && parsedDay > 100;
    next.day = isClassicMachineDay ? 100 : parsedDay;
    if (p.get("play") !== "1" && p.get("play") !== "true") {
      next.playing = false;
    }
  } else if (isMaxShowcase || next.sourceId === CLASSIC_MAXED_CITY_ID || next.sourceId.startsWith("synthetic:max-")) {
    next.day = 100;
    if (p.get("play") !== "1" && p.get("play") !== "true") {
      next.playing = false;
    }
  } else if (cityParam && p.get("play") !== "1" && p.get("play") !== "true") {
    next.playing = false;
  }
  const view = p.get("lens") ?? p.get("view");
  if (view === "city" || view === "agents" || view === "policies" || view === "signals" || view === "trade" || view === "awake" || view==="score" || view==="custom") next.view = view;
  next.layers=readLayers(p);
  const agentParam = p.get("agent") ?? p.get("seat") ?? p.get("follow");
  if (agentParam && agentParam.trim()) {
    const raw = agentParam.trim();
    const numMatch = /^agent[-_\s]?(\d+)$/i.exec(raw);
    if (numMatch) {
      const idx = Math.max(0, Number(numMatch[1]) - 1);
      next.selectedSeat = `S${String(idx).padStart(2, "0")}`;
    } else {
      next.selectedSeat = raw;
    }
  }
  const metric = p.get("metric") ?? p.get("policyMetric");
  if (metric === "policies" || metric === "firings" || metric === "loops" || metric === "refusals" || metric === "imports") {
    next.policyMetric = metric;
  }
  const zoom = p.get("zoom");
  if (zoom === "street" || zoom === "district" || zoom === "macro") next.zoom = zoom;
  if (p.get("split") === "1" || p.get("split") === "true") next.splitCompare = true;
  const sr = p.get("splitRatio");
  next.splitRatio = sr !== null && Number.isFinite(Number(sr))
    ? clampSplitRatio(Number(sr))
    : clampSplitRatio(next.splitRatio ?? 0.5);
  const cf = p.get("cartFilter");
  if (p.get("paths")==="streets") next.tradePathMode="streets";
  const good = p.get("good");
  if (good && /^[a-z0-9_ -]{1,48}$/i.test(good)) next.tradeGood=good;
  const sky = parseShareLinkUrl(search).sky;
  if (sky) next.atmospherePreset = resolveSoundscapeAtmosphere(sky) as AtmospherePreset;
  next.cartFilter = (cf === "all" || cf === "policy" || cf === "hand")
    ? cf
    : (next.cartFilter ?? "all");
  if (p.get("labels") === "0" || p.get("labels") === "false") next.showLabels = false;
  if (p.get("pawns") === "0" || p.get("pawns") === "false") next.showAgentPawns = false;
  if (p.get("bubbles") === "0" || p.get("bubbles") === "false") next.showSpeechBubbles = false;
  if (p.get("traffic") === "1" || p.get("traffic") === "true") next.showTrafficInAnalysis = true;
  const sf = p.get("signalFilter");
  if (sf === "all" || sf === "direct" || sf === "market") next.signalFilter = sf;
  const prod = p.get("producers") ?? p.get("tradeProducerGood");
  if (prod === "none" || prod === "all" || prod === "grain" || prod === "bread" || prod === "cloth" || prod === "bricks" || prod === "timber" || prod === "wine") {
    next.tradeProducerGood = prod;
  }
  const styleParam = parseArchitecturalStyleParam(p.get("style"));
  if (styleParam) next.architecturalStyle = styleParam;
  const roadParam = parseRoadAppearanceParam(p.get("road"));
  if (roadParam) next.roadAppearance = roadParam;
  const lvlParam = parseLevelPreviewParam(p.get("lvl") ?? p.get("level"));
  if (lvlParam != null) next.levelPreviewOverride = lvlParam;
  if (p.get("sound") === "1" || p.get("sound") === "true") next.soundFeedback = true;
  if (p.get("cinema") === "1" || p.get("cinema") === "true" || p.get("hideHud") === "1" || p.get("photo") === "1") next.cinema = true;
  if (p.get("playing") === "0" || p.get("playing") === "false") next.playing = false;
  return next;
}

const WELCOME_STORAGE_KEY = "eridu_welcome_dismissed_v1";

/** Suppress the first-visit orientation pill when dismissed, in gallery/QA mode, or in Photo Mode. */
export function shouldSuppressWelcomePill(search: string): boolean {
  const p = new URLSearchParams(search);
  if (
    p.has("gallery") ||
    p.has("qa") ||
    p.get("cinema") === "1" ||
    p.get("cinema") === "true" ||
    p.get("hideHud") === "1" ||
    p.get("photo") === "1"
  ) {
    return true;
  }
  try {
    return window.localStorage.getItem(WELCOME_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

/** Pure summary stats for the active Policy Density metric across all agents in a day frame. */
export function policyMetricStats(frame: ResearchDayFrame | null, metric: PolicyMetric): {
  min: number;
  avg: number;
  max: number;
  total: number;
} {
  if (!frame || !frame.agents.length) return { min: 0, avg: 0, max: 0, total: 0 };
  const valueOf = (a: AgentDistrictData) => {
    if (metric === "policies") return a.policyCount;
    if (metric === "firings") return a.firingsToday;
    if (metric === "loops") return a.loopPassesToday;
    if (metric === "refusals") return a.refusalsToday;
    return a.libraryImports;
  };
  let min = Infinity, max = -Infinity, total = 0;
  for (const a of frame.agents) {
    const v = valueOf(a);
    if (v < min) min = v;
    if (v > max) max = v;
    total += v;
  }
  return { min, avg: total / frame.agents.length, max, total };
}

/** Pure filter for the Agent Search Jump box (supports seat id, displayName, specialization, or hex coords). */
export function filterAgents(agents: readonly AgentDistrictData[], query: string, limit = 10): AgentDistrictData[] {
  const q = query.trim().toLowerCase();
  if (!q) return agents.slice(0, limit);
  return agents
    .filter((a) =>
      a.displayName.toLowerCase().includes(q)
      || a.seat.toLowerCase().includes(q)
      || a.specialization.toLowerCase().includes(q)
      || `${a.q},${a.r}`.includes(q),
    )
    .slice(0, limit);
}

/** Labels for single-WebGL pixel-locked Split View (`City` left vs active Info-View right). */
export function splitViewTags(view: InfoView, day: number): { left: string; right: string } {
  const rightView = view === "city" ? "Policies" : (INFO_VIEWS.find((v) => v.id === view)?.label ?? "Overlay");
  return {
    left: `City · Day ${day}`,
    right: `${rightView} · Day ${day}`,
  };
}


/** Load lightweight per-day summary points for the full-width sparkline scrubber & Economy Scores header. */
type RawSummaryTimelineRow = {
  day: number;
  score: number;
  wealth: number;
  components?: { buildings?: number; stock?: number; coin?: number; debt?: number; escrow?: number };
  workers?: number;
  automation?: { policies?: number; signals?: number };
  orders_settled?: number;
  refusals?: number;
  gives?: number;
  takes?: number;
};

function mapSummaryRowsToTimelinePoints(rawRows: readonly RawSummaryTimelineRow[]): TimelineDayPoint[] {
  const rows = [...rawRows].filter((r) => r.day >= 1).sort((a, b) => a.day - b.day);
  const thresholds = [10_000, 100_000, 1_000_000, 10_000_000];
  let nextThreshIdx = 0;
  let sawPolicies = false;
  return rows.map((r) => {
    const pols = r.automation?.policies ?? 0;
    let milestone = false;
    if (!sawPolicies && pols > 0) {
      sawPolicies = true;
      milestone = true;
    }
    while (nextThreshIdx < thresholds.length && r.score >= thresholds[nextThreshIdx]!) {
      milestone = true;
      nextThreshIdx++;
    }
    if ((r.orders_settled ?? 0) >= 3) milestone = true;
    return {
      day: r.day,
      score: r.score,
      wealth: r.wealth,
      buildingsValue: r.components?.buildings ?? 0,
      workers: r.workers ?? 0,
      policies: pols,
      ordersSettled: r.orders_settled ?? 0,
      refusals: r.refusals ?? 0,
      milestone,
    };
  });
}

async function loadTimelineSummary(sourceId: string, totalDays: number): Promise<TimelineDayPoint[]> {
  if (!sourceId || sourceId === "auto") return [];
  if (sourceId.startsWith("synthetic:")) {
    const maxDay = Math.max(1, totalDays);
    const step = maxDay > 24 ? Math.ceil(maxDay / 24) : 1;
    const days: number[] = [];
    for (let d = 1; d <= maxDay; d += step) days.push(d);
    if (days[days.length - 1] !== maxDay) days.push(maxDay);
    const frames = await Promise.all(days.map((d) => loadResearchDay(sourceId, d)));
    return frames.map((f, idx) => ({
      day: f.day,
      score: f.score,
      wealth: f.agents.reduce((s, a) => s + a.wealth, 0),
      buildingsValue: f.totalBuildings,
      workers: f.agents.reduce((s, a) => s + a.workers, 0),
      policies: f.totalPolicies,
      ordersSettled: 0,
      refusals: f.totalRefusalsToday,
      milestone: idx === 0 || idx === frames.length - 1 || f.totalPolicies > (frames[idx - 1]?.totalPolicies ?? 0) + 8,
    }));
  }
  let rows: RawSummaryTimelineRow[] = [];
  if (isCommunitySourceId(sourceId)) {
    const slug = sourceId.slice("cities/".length).split("/")[0] ?? "";
    const res = await fetch(resolvePublicUrl(`/cities/${encodeURIComponent(slug)}/cache/export/observer/aggregates/daily_summary.json`), { cache: "default" });
    if (res.ok) {
      const parsed = (await res.json()) as { days?: RawSummaryTimelineRow[] } | RawSummaryTimelineRow[];
      rows = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.days) ? parsed.days : []);
    }
  } else {
    const { openCachedRun } = await import("../load");
    const run = await openCachedRun(sourceId);
    rows = [...run.summary];
  }
  return mapSummaryRowsToTimelinePoints(rows);
}




function ViewIcon({ id }: { id: InfoView }) {
  if(id==="score" || id==="custom")return <svg viewBox="0 0 18 18" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5">
    {id==="score"?<path d="M2 16h14M3 14V8h2v6m3 0V2h2v12m3 0V5h2v9"/>:<path d="M2 4h14M2 9h14M2 14h14M6 2v4m6 1v4m-5 1v4"/>}
  </svg>;
  if (id === "city") {
    return (
      <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true">
        <path d="M2 15h14v-1.5H2zm1.5-2.5V7l3-2.5L9.5 7v5.5h-2v-3h-2v3zm7 0V4.5L13 3l2.5 1.5v8h-1.8v-2.2h-1.4v2.2z" fill="currentColor" />
      </svg>
    );
  }
  if (id === "policies") {
    return (
      <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true">
        <rect x="2.5" y="9.5" width="3.5" height="6" rx="0.6" fill="currentColor" opacity="0.65" />
        <rect x="7.2" y="6" width="3.5" height="9.5" rx="0.6" fill="currentColor" opacity="0.85" />
        <rect x="12" y="2.5" width="3.5" height="13" rx="0.6" fill="currentColor" />
      </svg>
    );
  }
  if (id === "signals") {
    return (
      <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true">
        <circle cx="9" cy="9" r="2.2" fill="currentColor" />
        <path d="M5.4 5.4a5.1 5.1 0 0 0 0 7.2M12.6 5.4a5.1 5.1 0 0 1 0 7.2M3 3a8.5 8.5 0 0 0 0 12M15 3a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" />
      </svg>
    );
  }
  if (id === "trade") {
    return (
      <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true">
        <path d="M2 11.5h10.5l1.8-4.5H5.5L4.5 5H2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
        <circle cx="6.2" cy="14" r="1.5" fill="currentColor" />
        <circle cx="11.8" cy="14" r="1.5" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 18 18" width="16" height="16" aria-hidden="true">
      <circle cx="9" cy="9" r="5.5" fill="none" stroke="currentColor" stroke-width="1.5" />
      <path d="M9 5.5V9l2.6 1.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
    </svg>
  );
}

/** Stylized MMORPG Tabletop Meeple Crest SVG in the agent's exact faction roof color with Awake/Asleep aura. */
function MeepleAvatarSvg({
  colorCss,
  awake,
  size = 44,
}: {
  colorCss: string;
  awake: boolean;
  effort?: string;
  size?: number;
}) {
  return (
    <div class={`obs-meeple-crest${awake ? " awake" : " asleep"}`} style={`width:${size}px;height:${size}px;`}>
      <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">
        <defs>
          <radialGradient id={`mHalo-${colorCss.replace("#", "")}-${awake ? "1" : "0"}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stop-color={awake ? "#fbbf24" : "#64748b"} stop-opacity={awake ? "0.34" : "0.22"} />
            <stop offset="100%" stop-color={awake ? "#fbbf24" : "#334155"} stop-opacity="0" />
          </radialGradient>
        </defs>
        <circle cx="24" cy="24" r="22" fill={`url(#mHalo-${colorCss.replace("#", "")}-${awake ? "1" : "0"})`} />
        <circle
          cx="24"
          cy="24"
          r="20"
          fill="rgba(12, 18, 28, 0.72)"
          stroke={awake ? "#fbbf24" : "rgba(148, 163, 184, 0.45)"}
          stroke-width={awake ? "1.6" : "1.2"}
          stroke-dasharray={awake ? undefined : "3 2.5"}
        />
        {/* Ornamental pedestal ring */}
        <ellipse cx="24" cy="39" rx="11.5" ry="2.6" fill="rgba(56, 189, 248, 0.25)" stroke={awake ? "#fbbf24" : "#94a3b8"} stroke-width="0.9" />
        {/* Cloaked Meeple body */}
        <path
          d="M15 37.5 L17.5 26.5 L12.5 24.5 L14.5 20.2 L20 21.6 L24 19.5 L28 21.6 L33.5 20.2 L35.5 24.5 L30.5 26.5 L33 37.5 Z"
          fill={colorCss}
          stroke="rgba(255,255,255,0.42)"
          stroke-width="1"
          stroke-linejoin="round"
        />
        {/* Meeple head */}
        <circle cx="24" cy="14.5" r="5" fill={colorCss} stroke="rgba(255,255,255,0.55)" stroke-width="1" />
        {/* Gilded crown / scroll crest */}
        <path d="M20.2 9.8 L22 7 L24 9 L26 7 L27.8 9.8 Z" fill="#fbbf24" stroke="#78350f" stroke-width="0.6" />
        {/* Sleep crescent moon when asleep */}
        {!awake && (
          <path d="M35.5 9.5a4.5 4.5 0 1 0 3.8 6.8a3.6 3.6 0 1 1 -3.8 -6.8z" fill="#93c5fd" opacity="0.9" />
        )}
      </svg>
    </div>
  );
}


const HOME_PORTRAIT_SRC: Record<HomeBuildingKind, string> = {
  ziggurat: resolvePublicUrl("/brand/buildings/ziggurat.png"),
  citadel: resolvePublicUrl("/brand/buildings/basilica.png"),
  mega: resolvePublicUrl("/brand/buildings/basilica.png"),
  guild: resolvePublicUrl("/brand/buildings/guild_hall.png"),
  house: resolvePublicUrl("/brand/buildings/townhouse.png"),
};

/** Museum-grade Anno/Civ-style painterly architectural miniature portrait with CTA cleanly below artwork. */
function HomeBuildingPortrait({
  kind,
  name,
  onFocus,
}: {
  kind: HomeBuildingKind;
  name: string;
  onFocus: () => void;
}) {
  const src = HOME_PORTRAIT_SRC[kind] ?? HOME_PORTRAIT_SRC.house;
  return (
    <button
      type="button"
      class="obs-home-portrait-frame"
      onClick={onFocus}
      title={`Go to ${name}`}
    >
      <img src={src} alt={name} class="obs-home-portrait-img" />
      <span class="obs-home-portrait-cta">Go to district →</span>
    </button>
  );
}



/** Compact Cities: Skylines Info-View Legend & Metric Card (top-left normally, right-pane docked in Split Compare). */
function InfoViewLegendCard({
  layers,
  view,
  policyMetric,
  cartFilter,
  signalFilter,
  tradeProducerGood,
  pathMode, good, onPaths,
  showTrafficInAnalysis,
  frame,
  telemetry,
  selectedAgentName,
  splitCompare,
  splitRatio,
  railLeftOffset,
  rightInspectorKind,
  onMetric,
  onCartFilter,
  onSignalFilter,
  onTradeProducer,
  onToggleTraffic,
  onClose,
  embedded = false,
  customFilter,
  onCustomFilterChange,
  onStageFlowsChange,
  onToggleSignalChannel,
  onSelectSignalChannelPill,
  onJumpDay,
  lensStats,
  theme,
}: {
  layers: LayerControls;
  view: InfoView;
  policyMetric: PolicyMetric;
  cartFilter: CartFilterMode;
  signalFilter: SignalFilterMode;
  tradeProducerGood: TradeProducerGood;
  pathMode: "corridors" | "streets";
  good: string;
  onPaths: (mode: "corridors" | "streets", good:string) => void;
  showTrafficInAnalysis: boolean;
  frame: ResearchDayFrame | null;
  telemetry: (ObservatoryTelemetry & { signalsEdgesTotal?: number; signalsEdgesDrawn?: number }) | null;
  selectedAgentName?: string | null;
  splitCompare: boolean;
  splitRatio: number;
  railLeftOffset: number;
  rightInspectorKind: "none" | "cart" | "building" | "agent";
  onMetric: (m: PolicyMetric) => void;
  onCartFilter: (f: CartFilterMode) => void;
  onSignalFilter: (f: SignalFilterMode) => void;
  onTradeProducer: (g: TradeProducerGood) => void;
  onToggleTraffic: (show: boolean) => void;
  onClose: () => void;
  embedded?: boolean;
  customFilter?: CustomFilterConfig;
  onCustomFilterChange?: (next: CustomFilterConfig) => void;
  onStageFlowsChange?: (next: StageFlowConfig) => void;
  onToggleSignalChannel?: (ch: import("./trade-pipelines").SignalChannelId) => void;
  onSelectSignalChannelPill?: (channel: "all" | "direct" | "order" | "market" | "trader") => void;
  onJumpDay?: (day: number) => void;
  lensStats?: LensStats | null;
  theme?: "light" | "dark";
}) {
  if (view === "city" && !embedded) return null;

  const eventsUnavailable = Boolean(frame?.eventsUnavailable);
  void policyMetric;
  void onMetric;
  void onSignalFilter;
  const trips = useMemo(()=> (frame?.carts??[]).filter(t=>!good || t.good===good),[frame,good]);
  const tradeMix = useMemo(() => commodityMixOf(trips, cartFilter), [trips, cartFilter]);
  const tradeSlices = useMemo(() => {
    const ink:Record<string,string>={
      coin:"#996b20", bricks:"#a44730", furniture:"#446775", cloth:"#6c5375",
      timber:"#826043", bread:"#667046", wine:"#89394a", grain:"#b68a3a",
    };
    return rollupPieSlices(tradeMix.slices,6).map(s=>({...s,color:ink[s.label.toLowerCase()]??"#81796b"}));
  }, [tradeMix.slices]);
  const sigCounts = useMemo(() => signalLayerCounts(frame), [frame]);
  const policyCarts = useMemo(() => trips.filter((c) => c.by === "policy").length, [trips]);
  const totalRoutes = trips.length;
  const totalLedgerLegs = useMemo(
    () => tradeMix.filtered.reduce((s, c) => s + (c.eventCount ?? 1), 0),
    [tradeMix],
  );
  const handCarts = totalRoutes - policyCarts;
  const stageFlowsNow = layers.state.stageFlows ?? DEFAULT_STAGE_FLOW_CONFIG;
  const showAllRoutes = Boolean(stageFlowsNow.showAllRoutes);
  const toggleShowAllRoutes = () => onStageFlowsChange?.({ ...stageFlowsNow, showAllRoutes: !showAllRoutes });

  // Worked real example for Policies legend (§4.5): first fired policy of seat with most firings today
  const policyWorkedExample = useMemo(() => {
    if (!frame || view !== "policies") return null;
    const sortedAgents = [...frame.agents].sort((a, b) => b.firingsToday - a.firingsToday || a.index - b.index);
    const topAgent = sortedAgents[0];
    if (!topAgent || topAgent.firingsToday <= 0) return null;
    const fired = [...topAgent.policies]
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .find((p) => p.firedToday > 0 || p.outcomeToday === "applied" || p.outcomeToday === "partial");
    if (!fired) return null;
    const idMap = buildAgentIdentityMap(frame.agents);
    const seatLabel = (s: string) => idMap.get(s)?.nickname ?? agentName(s);
    const sent = describePolicy(fired, frame.day, seatLabel);
    const whenLead = sent.when.toLowerCase() === "every day" ? "Every day" : `When ${sent.when}`;
    return {
      owner: seatLabel(topAgent.seat),
      title: sentenceCasePolicyTitle(fired.name),
      sentence: `${whenLead} → ${sent.action}`,
      count: sent.outcome.count,
    };
  }, [frame, view]);

  // Signals channel pill filter selection (§5.3)
  const activeSigChannels = layers.state.signalChannels;
  const isSigChannelOn = (id: "direct" | "order" | "market" | "trader") => activeSigChannels?.[id] !== false;
  const sigPillSelected: "all" | "direct" | "order" | "market" | "trader" = (() => {
    const ids = ["direct", "order", "market", "trader"] as const;
    const onIds = ids.filter((id) => isSigChannelOn(id));
    if (onIds.length === 1) return onIds[0]!;
    return "all";
  })();

  void splitCompare;
  void splitRatio;
  void railLeftOffset;
  void rightInspectorKind;
  void onClose;
  void embedded;

  return (
    <>
      {view === "agents" && (
        <div class="obs-legend-body">
          <StageFlowToggles
            config={stageFlowsNow}
            onChange={(next) => onStageFlowsChange?.(next)}
            signalChannels={layers.state.signalChannels}
            onToggleSignalChannel={onToggleSignalChannel}
            talkCount={frame?.messages?.length ?? 0}
            tradeCount={frame?.carts?.length ?? 0}
            lensStats={lensStats}
            enableHotkeys
            theme={theme}
          />
        </div>
      )}
      {view === "score" && <LayerSheet {...layers} />}
      {view === "custom" && (
        customFilter && onCustomFilterChange
          ? <CustomFilterPanel config={customFilter} onChange={onCustomFilterChange} frame={frame} />
          : <LayerSheet {...layers} />
      )}
      {view === "policies" && (
        <div class="obs-legend-body" data-theme={theme}>
          {(frame?.day ?? 1) <= 1 && (frame?.totalPolicies ?? 0) === 0 && (lensStats?.total ?? 0) === 0 && (
            <div class="sl-density-row" data-testid="policies-day1-empty">
              <span>No rules yet. The first ones appear on Day 2.</span>
              {onJumpDay && (
                <button
                  type="button"
                  class="sl-show-all-btn"
                  onClick={() => onJumpDay(2)}
                >
                  Jump to Day 2
                </button>
              )}
            </div>
          )}
          {policyWorkedExample && (
            <div class="pl-example">
              <span class="pl-example-meta">
                {policyWorkedExample.owner} · {policyWorkedExample.title}
              </span>
              <span class="pl-example-text">
                {policyWorkedExample.sentence} · Fired ×{policyWorkedExample.count}
              </span>
            </div>
          )}
          <div class="pl-outcome-grid" aria-label="Policy outcomes">
            <span class="pl-outcome-item"><OutcomeMarker kind="fired" />Fired</span>
            <span class="pl-outcome-item"><OutcomeMarker kind="idle" />Idle</span>
            <span class="pl-outcome-item"><OutcomeMarker kind="refused" />Refused</span>
            <span class="pl-outcome-item"><OutcomeMarker kind="unknown" />Unknown</span>
          </div>
          <div class="pl-shade-row" aria-label="District policy shade key">
            <span>Fewer</span>
            <span class="pl-swatches" aria-hidden="true">
              <i class="pl-swatch s1" />
              <i class="pl-swatch s2" />
              <i class="pl-swatch s3" />
            </span>
            <span>More policies fired today</span>
          </div>
          {(() => {
            const shown = lensStats?.lens === "policies" ? lensStats.shown : null;
            const total = lensStats?.lens === "policies" ? lensStats.total : null;
            if (shown == null || total == null || total <= 0) return null;
            return (
              <div class="sl-density-row">
                <span>
                  Showing <b>{shown}</b> of <b>{total}</b> dependencies
                </span>
                {(shown < total || showAllRoutes) && (
                  <button
                    type="button"
                    class="sl-show-all-btn"
                    aria-pressed={showAllRoutes}
                    onClick={toggleShowAllRoutes}
                  >
                    {showAllRoutes ? "Top 10" : "Show all"}
                  </button>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {view === "signals" && (() => {
        const directCount = lensStats?.lens === "signals" && lensStats.byChannel ? lensStats.byChannel.direct.total : sigCounts.direct;
        const ordersCount = lensStats?.lens === "signals" && lensStats.byChannel ? lensStats.byChannel.orders.total : sigCounts.orders;
        const marketCount = lensStats?.lens === "signals" && lensStats.byChannel ? lensStats.byChannel.market.total : sigCounts.market;
        const traderCount = lensStats?.lens === "signals" && lensStats.byChannel ? lensStats.byChannel.trader.total : sigCounts.traders;
        const allCount = directCount + ordersCount + marketCount + traderCount;
        const total = lensStats?.lens === "signals" ? lensStats.total : (telemetry?.signalsEdgesTotal ?? allCount);
        const drawn = lensStats?.lens === "signals" ? lensStats.shown : telemetry?.signalsEdgesDrawn;
        const sampleTheme = theme === "dark" ? "dark" : "light";
        return (
          <div class="obs-legend-body" data-theme={theme}>
            <div class="sl-pill-grid" role="group" aria-label="Signal channels">
              <button
                type="button"
                class="sl-pill"
                aria-pressed={sigPillSelected === "all"}
                disabled={allCount === 0}
                onClick={() => onSelectSignalChannelPill?.("all")}
              >
                <span>All</span>
                <span class="sl-pill-count">{eventsUnavailable ? "…" : allCount}</span>
              </button>
              <button
                type="button"
                class="sl-pill"
                aria-pressed={sigPillSelected === "direct"}
                disabled={directCount === 0}
                onClick={() => onSelectSignalChannelPill?.(sigPillSelected === "direct" ? "all" : "direct")}
              >
                <span
                  class="sl-pill-sample"
                  aria-hidden="true"
                  dangerouslySetInnerHTML={{ __html: renderInkLegendSampleSvg("direct", sampleTheme) }}
                />
                <span>Direct</span>
                <span class="sl-pill-count">{eventsUnavailable ? "…" : directCount}</span>
              </button>
              <button
                type="button"
                class="sl-pill"
                aria-pressed={sigPillSelected === "order"}
                disabled={ordersCount === 0}
                onClick={() => onSelectSignalChannelPill?.(sigPillSelected === "order" ? "all" : "order")}
              >
                <span
                  class="sl-pill-sample"
                  aria-hidden="true"
                  dangerouslySetInnerHTML={{ __html: renderInkLegendSampleSvg("orders", sampleTheme) }}
                />
                <span>Orders</span>
                <span class="sl-pill-count">{eventsUnavailable ? "…" : ordersCount}</span>
              </button>
              <button
                type="button"
                class="sl-pill"
                aria-pressed={sigPillSelected === "market"}
                disabled={marketCount === 0}
                onClick={() => onSelectSignalChannelPill?.(sigPillSelected === "market" ? "all" : "market")}
              >
                <span
                  class="sl-pill-sample"
                  aria-hidden="true"
                  dangerouslySetInnerHTML={{ __html: renderInkLegendSampleSvg("market", sampleTheme) }}
                />
                <span>Market</span>
                <span class="sl-pill-count">{eventsUnavailable ? "…" : marketCount}</span>
              </button>
              <button
                type="button"
                class="sl-pill"
                aria-pressed={sigPillSelected === "trader"}
                disabled={traderCount === 0}
                onClick={() => onSelectSignalChannelPill?.(sigPillSelected === "trader" ? "all" : "trader")}
              >
                <span
                  class="sl-pill-sample"
                  aria-hidden="true"
                  dangerouslySetInnerHTML={{ __html: renderInkLegendSampleSvg("trader", sampleTheme) }}
                />
                <span>Trader</span>
                <span class="sl-pill-count">{eventsUnavailable ? "…" : traderCount}</span>
              </button>
            </div>
            <div class="sl-direction-note">Arrows point to the reader.</div>
            {selectedAgentName ? (
              <div class="obs-sig-coverage focused">
                Focused on <b>{selectedAgentName}</b> · showing all links
              </div>
            ) : drawn !== undefined && total > 0 ? (
              <div class="sl-density-row">
                <span>
                  Showing <b>{drawn}</b> of <b>{total}</b>
                </span>
                {(drawn < total || showAllRoutes) && (
                  <button
                    type="button"
                    class="sl-show-all-btn"
                    aria-pressed={showAllRoutes}
                    onClick={toggleShowAllRoutes}
                  >
                    {showAllRoutes ? "Top 12" : "Show all"}
                  </button>
                )}
              </div>
            ) : null}
            <label class="obs-inline-toggle">
              <input
                type="checkbox"
                checked={showTrafficInAnalysis}
                onChange={(e) => onToggleTraffic((e.currentTarget as HTMLInputElement).checked)}
              />
              <span>Show city movement</span>
            </label>
          </div>
        );
      })()}

      {view === "trade" && (
        <div class="obs-legend-body">
          {/* Colored Houses Legend (Origin vs Destination vs Hub vs Inactive!) */}
          <div class="eridu-house-legend" aria-label="Trade route house color key">
            <div class="eridu-house-legend-head">
              <span>District balance</span>
            </div>

            <div class="eridu-house-legend-grid">
              <span class="eridu-house-swatch"><i style="background:#2d8a7e" />Net Exporter</span>
              <span class="eridu-house-swatch"><i style="background:#c85a32" />Net Importer</span>
              <span class="eridu-house-swatch"><i style="background:#6b7db3" />Balanced Hub</span>
              <span class="eridu-house-swatch"><i style="background:#d8cfc4" />Inactive</span>
            </div>
          </div>

          {/* Calm Solid Policy Automation Gauge */}
          <div class="study-heading">
            <div class="study-tabs">
              <button type="button" aria-pressed={pathMode==="corridors"} onClick={()=>onPaths("corridors",good)}>Corridors</button>
              <button type="button" aria-pressed={pathMode==="streets"} onClick={()=>onPaths("streets",good)}>Streets</button>
            </div>
            <select aria-label="Show routes for commodity" value={good} onChange={e=>onPaths(pathMode,e.currentTarget.value)}>
              <option value="">All goods</option>
              {Array.from(new Set([...(frame?.carts.map(t=>t.good)??[]),...(good?[good]:[])])).sort().map(g=><option value={g}>{g}</option>)}
            </select>
          </div>
          <div class="obs-flow-gauge">
            <div class="obs-flow-top">
              <span>Policy-driven routes</span>
              <b>{eventsUnavailable ? "… (events unavailable)" : `${policyCarts} of ${totalRoutes} (${tradeMix.policyPct}%)`}</b>
            </div>
            <div class="obs-flow-solid-track">
              <i style={`width:${eventsUnavailable ? 0 : tradeMix.policyPct}%`} />
            </div>
          </div>

          <div class="study-tabs" role="group" aria-label="Cart dispatch filter">
            {([["all","All"],["policy","Policy"],["hand","Direct"]] as const).map(([id,label])=>
              <button type="button" aria-pressed={cartFilter===id} onClick={()=>onCartFilter(id)}>
                {label} {eventsUnavailable?"…":id==="all"?totalRoutes:id==="policy"?policyCarts:handCarts}
              </button>)}
          </div>
          <label class="study-heading">Highlight producers
            <select aria-label="Highlight producer buildings by good" value={tradeProducerGood}
              onChange={e=>onTradeProducer(e.currentTarget.value as TradeProducerGood)}>
              {TRADE_PRODUCER_OPTIONS.map(opt=><option value={opt.id}>{opt.label}</option>)}
            </select>
          </label>
          {/* Crisp Sorted Horizontal Commodity Bars */}
          <div class="obs-trade-head">
            <span>Transferred · Day {frame?.day ?? 0}</span>
            <b>{eventsUnavailable ? "…" : `${formatCompact(tradeMix.totalQty)} units`}</b>
          </div>
          {!eventsUnavailable && tradeMix.filtered.length > 0 && (
            <div class="obs-trade-unit-sub">
              <span>{tradeMix.filtered.length} {tradeMix.filtered.length === 1 ? "route" : "routes"} · {totalLedgerLegs} {totalLedgerLegs === 1 ? "ledger leg" : "ledger legs"}</span>
            </div>
          )}
          <div class="obs-trade-bars">
            {eventsUnavailable ? (
              <span class="obs-muted">Event data unavailable · live cart cargo suppressed.</span>
            ) : tradeSlices.length === 0 ? (
              <span class="obs-muted">No carts matching filter.</span>
            ) : (() => {
              const maxSlice = Math.max(1, ...tradeSlices.map((s) => s.value));
              return tradeSlices.map((s) => (
                <div class="obs-trade-bar-row">
                  <span class="tb-name"><i style={`background:${s.color}`} />{s.label}</span>
                  <div class="tb-track">
                    <i style={`width:${Math.max(4, (s.value / maxSlice) * 100).toFixed(1)}%;background:${s.color}`} />
                  </div>
                  <b class="tb-val">{formatCompact(s.value)}</b>
                </div>
              ));
            })()}
          </div>
          <p class="obs-hint">Select a route or cart for its ledger. E2 records transfers. The city illustrates their paths.</p>
        </div>
      )}

      {view === "awake" && (
        <div class="obs-legend-body">
          <div class="eridu-color-rule" style="margin-bottom:4px;">Colors show which agents are awake.</div>
          <div class="obs-stat-strip">
            <span>Awake: <b>{frame?.awakeCount ?? 0}</b></span>
            <span>Asleep: <b>{frame?.asleepCount ?? 0}</b></span>
          </div>
          {frame && frame.agentCount > 0 && (
            <div class="obs-ratio-bar" aria-hidden="true">
              <i class="r-awake" style={`width:${(frame.awakeCount / frame.agentCount) * 100}%`} />
              <i class="r-asleep" style={`width:${(frame.asleepCount / frame.agentCount) * 100}%`} />
            </div>
          )}
          <ul class="obs-key-list">
            <li><i class="sw-box amber" />Awake · active reasoning turn</li>
            <li><i class="sw-box slate" />Asleep · running automated policies</li>
            <li><i class="sw-box coral" />Early signal / error wake</li>
          </ul>
          <p class="obs-hint">Column height reflects daily compute spent per district.</p>
        </div>
      )}
    </>
  );
}

const ARCHIVE_LAB_FILTERS: readonly { id: RunArchiveLabFilter; label: string; logo?: string }[] = [
  { id: "all", label: "All Runs" },
  { id: "openai", label: "OpenAI", logo: resolvePublicUrl("/brand/models/openai.svg") },
  { id: "google", label: "DeepMind", logo: resolvePublicUrl("/brand/models/gemini-color.svg") },
  { id: "anthropic", label: "Anthropic", logo: resolvePublicUrl("/brand/models/claude-color.svg") },
  { id: "thinkingmachines", label: "Thinking Machines", logo: resolvePublicUrl("/brand/models/thinkingmachines.svg") },
  { id: "synthetic", label: "Stress Benchmarks", logo: resolvePublicUrl("/brand/open-eridu-sun-mark.svg") },
];

const ARCHIVE_SCALES: readonly { id: RunArchiveScaleFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "20", label: "20 Agents" },
  { id: "10", label: "10 Agents" },
  { id: "5", label: "5 Agents" },
  { id: "3", label: "3 Agents" },
];

const FINDINGS_MODAL_HELPERS: FindingsModalHelpers = {
  countRuns,
  normalizeUnavailableContinuation,
  selectFig2RepresentativeRuns,
  computePublicationExclusionReason,
  computeFig3RegimeData,
  computeRegimeSensitivity,
  formatFig2SeriesStatus,
  formatRegimeBadge,
  csvHeader: FINDINGS_CSV_HEADER,
  buildFindingsCsvRow,
  buildFindingsJsonRecord,
  buildBibtexCitation,
};

/** Slim Anchored ERiDU v11 Run Spec & Provenance Popover (hotkey I). */
function SettlementInfoPopover({
  frame,
  activeRun,
  timeline,
  afterlifeSeries,
  afterlifeUnavailable = null,
  currentUrl,
  railLeftOffset,
  onOpenArchive,
  onClose,
}: {
  frame: ResearchDayFrame;
  activeRun: EnrichedRunOption | null;
  timeline?: readonly TimelineDayPoint[];
  afterlifeSeries?: AfterlifeSeries | null;
  afterlifeUnavailable?: UnavailableContinuationInfo | null;
  currentUrl: string;
  railLeftOffset: number;
  onOpenArchive: () => void;
  onClose: () => void;
}) {
  const [copiedMode, setCopiedMode] = useState<"none" | "bib" | "view" | "prov">("none");

  const brand = useMemo(() => resolveModelBrand(frame.modelId ?? activeRun?.rawModel ?? activeRun?.modelId, frame.runName), [frame.modelId, activeRun?.rawModel, activeRun?.modelId, frame.runName]);
  const title = frame.displayTitle ?? activeRun?.displayTitle ?? frame.runName;
  const logoUrl = resolvePublicUrl(frame.labLogo ?? activeRun?.labLogo ?? brand.logoUrl);
  const labId = frame.labId ?? activeRun?.labId ?? brand.labId;
  const seed = frame.seed ?? activeRun?.seed;
  const pinStatus = frame.pinStatus ?? activeRun?.pinStatus;
  const pinId = activeRun?.pinId;
  const rulesSha = frame.rulesSha ?? activeRun?.rulesSha;
  const rawModel = activeRun?.rawModel ?? frame.modelId ?? brand.rawModelId;
  const authD100Score = useMemo(
    () => resolveAuthoritativeDay100Score(activeRun?.finalScore, frame.day, frame.totalDays, frame.score, timeline),
    [activeRun?.finalScore, frame.day, frame.totalDays, frame.score, timeline],
  );
  const resolvedAfterlife = useMemo(() => {
    const liveSeries = afterlifeSeries ?? frame.afterlife ?? null;
    if (!activeRun && !liveSeries && !afterlifeUnavailable) return null;
    const baselineRun = activeRun
      ? { ...activeRun, finalScore: authD100Score }
      : { finalScore: authD100Score };
    return resolvePublishedContinuationSummary(
      baselineRun,
      liveSeries,
      afterlifeUnavailable,
    );
  }, [activeRun, authD100Score, afterlifeSeries, frame.afterlife, afterlifeUnavailable]);
  const afterlifeReg = formatRegimeBadge(
    resolvedAfterlife?.regime,
    resolvedAfterlife?.lastDay,
  );

  const flashCopied = (mode: "bib" | "view" | "prov") => {
    setCopiedMode(mode);
    window.setTimeout(() => setCopiedMode((cur) => (cur === mode ? "none" : cur)), 1800);
  };

  const copyBibtex = async () => {
    const bib = buildBibtexCitation({
      runName: frame.runName,
      title,
      modelId: rawModel,
      pinStatus,
      seed,
      rulesSha,
      day: frame.day,
      score: frame.score,
    });
    try {
      await navigator.clipboard.writeText(bib);
      flashCopied("bib");
    } catch { /* ignore */ }
  };

  const copyCurrentView = async () => {
    try {
      await navigator.clipboard.writeText(currentUrl);
      flashCopied("view");
    } catch { /* ignore */ }
  };

  const copyFullProvenance = async () => {
    const txt = buildFullProvenanceText({
      runName: frame.runName,
      title,
      labName: frame.labName ?? brand.labName,
      rawModel,
      agents: frame.agentCount,
      days: frame.totalDays,
      seed,
      pinStatus,
      pinId,
      rulesSha,
      fingerprint: frame.fingerprint ?? activeRun?.fingerprint,
      day: frame.day,
      score: frame.score,
      day100Score: authD100Score,
      afterlifeLastDay: activeRun?.afterlifeLastDay,
      afterlifeLastScore: activeRun?.afterlifeLastScore,
      afterlifeRegime: activeRun ? effectiveRunAfterlifeRegime(activeRun) : undefined,
      afterlifeStallVerified: activeRun ? isVerifiedStallRun(activeRun) : undefined,
      afterlifeSeries: afterlifeSeries ?? frame.afterlife ?? null,
      afterlifeUnavailable,
      url: currentUrl,
    });
    try {
      await navigator.clipboard.writeText(txt);
      flashCopied("prov");
    } catch { /* ignore */ }
  };

  return (
    <div class="obs-settlement-card slim-anchored" style={`left:${Math.max(14, railLeftOffset)}px;`} role="dialog" aria-label="Run Specification">
      <header class="obs-card-head">
        <div class="obs-head-title">
          <img src={logoUrl} alt="" class={`obs-spec-logo${isMonochromeLabLogo(labId) ? " mono" : ""}`} />
          <div class="obs-spec-title-col">
            <h3>{title}</h3>
            <small>Project ERiDU {VERSION} · {frame.runName}</small>
          </div>
        </div>
        <button type="button" class="obs-x" onClick={onClose} aria-label="Close Run Spec">×</button>
      </header>
      <div class="obs-settle-body slim">
        <dl class="obs-spec-dl">
          <div>
            <dt>Lab &amp; Model</dt>
            <dd>{frame.labName ?? brand.labName} · <code>{rawModel}</code></dd>
          </div>
          <div>
            <dt>Protocol</dt>
            <dd>
              {frame.agentCount} {frame.agentCount === 1 ? "agent" : "agents"} · {frame.totalDays}d Swarm
              {resolvedAfterlife ? formatProtocolContinuationSuffix(resolvedAfterlife) : ""}
            </dd>
          </div>
          <div>
            <dt>Seed</dt>
            <dd>{seed ? `Seed ${seed}` : "Default"}</dd>
          </div>
          <div>
            <dt>Model Pin</dt>
            <dd>
              {pinStatus === "verified" ? (
                <span class="obs-spec-chip pin-verified" title={`Provider returned immutable snapshot ID: ${pinId ?? "verified"}`}>Verified snapshot</span>
              ) : (
                <span class="obs-spec-chip pin-unpinned" title="Model pin unverified: provider did not return an immutable model digest; recorded under the live requested model alias">Unpinned (live alias)</span>
              )}
            </dd>
          </div>
          {rulesSha && (
            <div>
              <dt>Rules SHA</dt>
              <dd><code title={rulesSha}>{rulesSha.slice(0, 16)}…</code></dd>
            </div>
          )}
          {resolvedAfterlife?.hasContinuation ? (() => {
            const liveSeriesMeta = (afterlifeSeries ?? frame.afterlife ?? null) as MaybeValidatedSeries | null;
            return (
              <div>
                <dt>Afterlife</dt>
                <dd>
                  <b>{resolvedAfterlife.finalScore != null ? formatCompact(resolvedAfterlife.finalScore) : "…"}</b>{" "}
                  {resolvedAfterlife.loadFailed ? (
                    <span class="obs-regime-badge reg-stalled" data-spec-unavailable={resolvedAfterlife.unavailableKind ?? "error"}>
                      {resolvedAfterlife.unavailableKind === "missing" ? "Missing (404)" : "Load failed"}
                    </span>
                  ) : !resolvedAfterlife.isValid ? (
                    <span class="obs-regime-badge reg-stalled" data-spec-invalid="true">
                      Invalid · {formatValidationReason(liveSeriesMeta?.malformedReason)}
                    </span>
                  ) : (
                    <span
                      class={`obs-regime-badge ${afterlifeReg.cls}`}
                      title="Act II 30-day late vs. early growth pace ratio (distinct from the top bar's Day 400 ÷ Day 100 cumulative score multiple)"
                    >
                      {afterlifeReg.label}
                      {resolvedAfterlife.accel != null ? ` · ${resolvedAfterlife.accel.toFixed(2)}× pace` : ""}
                    </span>
                  )}
                  {resolvedAfterlife.catalogMismatch && (
                    <>
                      {" "}
                      <span class="obs-regime-badge reg-stalled" data-spec-conflict="catalog_mismatch" title="Catalog metadata conflicts with fetched continuation series">
                        Catalog Mismatch
                      </span>
                    </>
                  )}
                </dd>
              </div>
            );
          })() : null}
        </dl>

        <div class="obs-settle-actions">
          <button type="button" class="obs-stats-btn" onClick={() => { void copyBibtex(); }}>
            <span>{copiedMode === "bib" ? "BibTeX Copied ✓" : "Copy BibTeX Citation"}</span>
          </button>
          <button type="button" class="obs-mini-btn" onClick={() => { void copyCurrentView(); }}>
            {copiedMode === "view" ? "View Link Copied ✓" : "Copy current view"}
          </button>
          <button type="button" class="obs-mini-btn" onClick={() => { void copyFullProvenance(); }}>
            {copiedMode === "prov" ? "Provenance Copied ✓" : "Copy full provenance"}
          </button>
          <button type="button" class="obs-mini-btn" onClick={() => { onClose(); onOpenArchive(); }}>
            Switch Run
          </button>

        </div>
      </div>
      <i class="obs-spec-caret" aria-hidden="true" />
    </div>
  );
}



/** Left-Docked Agents Roster & Live Visibility Controls Drawer. */
function AgentsDrawer({
  frame,
  state,
  railLeftOffset,
  onPatchState,
  onJumpSeat,
  onClose,
}: {
  frame: ResearchDayFrame | null;
  state: ObservatoryState;
  railLeftOffset: number;
  onPatchState: (patch: Partial<ObservatoryState>) => void;
  onJumpSeat: (seat: string, tab?: CharacterCardTab) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [sortBy, setSortBy] = useState<"name" | "wealth" | "buildings" | "policies" | "awake">("wealth");

  const rows = useMemo(() => {
    const agents = frame?.agents ?? [];
    const q = query.trim().toLowerCase();
    const filtered = q
      ? agents.filter((a) =>
        a.displayName.toLowerCase().includes(q)
        || a.seat.toLowerCase().includes(q)
        || deriveArchetypeFromRoles(a).toLowerCase().includes(q)
        || a.specialization.toLowerCase().includes(q),
      )
      : [...agents];
    return filtered.sort((a, b) => {
      if (sortBy === "name") return a.index - b.index;
      if (sortBy === "buildings") return b.totalBuildings - a.totalBuildings || a.index - b.index;
      if (sortBy === "policies") return b.policyCount - a.policyCount || a.index - b.index;
      if (sortBy === "awake") return (b.awake ? 1 : 0) - (a.awake ? 1 : 0) || b.wealth - a.wealth;
      return b.wealth - a.wealth || a.index - b.index;
    });
  }, [frame?.agents, query, sortBy]);

  return (
    <aside class="obs-side-drawer agents-drawer" style={`left:${railLeftOffset}px;`} aria-label="Agents Roster and Visibility Controls">
      <header class="obs-card-head">
        <div class="obs-head-title">
          <h3>Agents ({frame?.agentCount ?? 0})</h3>
          {frame && <span class="obs-sub-pill">{frame.awakeCount} awake · {frame.asleepCount} asleep</span>}
        </div>
        <button type="button" class="obs-x" onClick={onClose} aria-label="Close Agents drawer">×</button>
      </header>

      {/* Live 3D Presence & Analysis Visibility Toggles */}
      <div class="obs-vis-toggles">
        <label class="obs-tog-chip">
          <input
            type="checkbox"
            checked={state.showAgentPawns}
            onChange={(e) => onPatchState({ showAgentPawns: (e.currentTarget as HTMLInputElement).checked })}
          />
          <span>Agent Pawns</span>
        </label>
        <label class="obs-tog-chip">
          <input
            type="checkbox"
            checked={state.showSpeechBubbles}
            onChange={(e) => onPatchState({ showSpeechBubbles: (e.currentTarget as HTMLInputElement).checked })}
          />
          <span>Speech Bubbles</span>
        </label>
        <label class="obs-tog-chip">
          <input
            type="checkbox"
            checked={state.showLabels}
            onChange={(e) => onPatchState({ showLabels: (e.currentTarget as HTMLInputElement).checked })}
          />
          <span>Nameplates</span>
        </label>
        <label class="obs-tog-chip">
          <input
            type="checkbox"
            checked={state.showTrafficInAnalysis}
            onChange={(e) => onPatchState({ showTrafficInAnalysis: (e.currentTarget as HTMLInputElement).checked })}
          />
          <span>Show city movement</span>
        </label>
      </div>

      {/* Search + Sort Bar */}
      <div class="obs-drawer-tools">
        <input
          type="search"
          class="obs-drawer-search"
          placeholder="Filter by agent, archetype, industry…"
          value={query}
          onInput={(e) => setQuery((e.currentTarget as HTMLInputElement).value)}
        />
        <div class="obs-pol-tabs">
          {([
            ["wealth", "Wealth"],
            ["buildings", "Bldgs"],
            ["policies", "Pols"],
            ["awake", "Sleep"],
            ["name", "Name"],
          ] as const).map(([id, lbl]) => (
            <button type="button" aria-selected={sortBy === id} onClick={() => setSortBy(id)}>{lbl}</button>
          ))}
        </div>
      </div>

      {/* Live MMORPG Agent Roster */}
      <div class="obs-roster-list">
        {rows.map((a) => {
          const colorCss = getAgentColorIdentity(a.seat,a.index).baseHex;
          const arch = deriveArchetypeFromRoles(a);
          const home = deriveHomeBuildingFromRoles(a);
          const isSelected = state.selectedSeat === a.seat;
          return (
            <button
              type="button"
              class={`obs-roster-row${isSelected ? " selected" : ""}`}
              onClick={() => onJumpSeat(a.seat)}
            >
              <MeepleAvatarSvg colorCss={colorCss} awake={a.awake} size={32} />
              <div class="obs-roster-main">
                <div class="obs-roster-top">
                  <i class="obs-swatch" style={`background:${colorCss}`} />
                  <b>{a.displayName}</b>
                  <span class={`obs-awake-pill${a.awake ? " awake" : " asleep"}`}>
                    {a.awake ? "Awake" : "Asleep"}
                  </span>
                </div>
                <div class="obs-roster-sub">
                  <span>{arch}</span>
                  <em>· {home.name}</em>
                </div>
              </div>
              <div class="obs-roster-val">
                <b>{formatCompact(a.wealth)}</b>
                <small>{formatCompact(a.totalBuildings)} bldgs · {pluralize(a.policyCount, "policy", "policies")}</small>
              </div>
            </button>
          );
        })}
      </div>
    </aside>
  );
}

/** Left-Docked Public Board Posts & Agent Chat / Broadcast Stream Drawer. */
function BoardDrawer({
  frame,
  railLeftOffset,
  onJumpSeat,
  onClose,
}: {
  frame: ResearchDayFrame | null;
  railLeftOffset: number;
  onJumpSeat: (seat: string, tab?: CharacterCardTab, focusMessageId?: string | null) => void;
  onClose: () => void;
}) {
  const [filter, setFilter] = useState<SocialFeedFilter>("all");
  const [query, setQuery] = useState("");
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());

  const feed = useMemo(() => buildSocialFeed(frame, filter, query), [frame, filter, query]);
  const toggleExpand = (k: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  return (
    <aside class="obs-side-drawer board-drawer" style={`left:${railLeftOffset}px;`} aria-label="Board Posts and Agent Talk">
      <header class="obs-card-head">
        <div class="obs-head-title">
          <h3>Board Posts &amp; Talk</h3>
          <span class="obs-sub-pill">{feed.length} items</span>
        </div>
        <button type="button" class="obs-x" onClick={onClose} aria-label="Close Board drawer">×</button>
      </header>

      <div class="obs-drawer-tools">
        <div class="obs-pol-tabs cols-4" role="tablist" aria-label="Social feed filter">
          {([
            ["all", "All"],
            ["posts", "Board Posts"],
            ["chat", "Chat"],
            ["today", "Today Only"],
          ] as const).map(([id, lbl]) => (
            <button type="button" role="tab" aria-selected={filter === id} onClick={() => setFilter(id)}>{lbl}</button>
          ))}
        </div>
        <input
          type="search"
          class="obs-drawer-search"
          placeholder="Search posts, messages, agents…"
          value={query}
          onInput={(e) => setQuery((e.currentTarget as HTMLInputElement).value)}
        />
      </div>

      <div class="obs-board-feed">
        {feed.length === 0 ? (
          <p class="obs-muted pad">No board posts or chat messages match this filter on Day {frame?.day ?? 0}.</p>
        ) : (
          feed.slice(0, 80).map((item) => {
            const expanded = expandedKeys.has(item.key);
            const isLong = item.text.length > 165;
            const deliveryStates = Object.values(item.delivery ?? {});
            const provedCount = deliveryStates.filter((v) => v === "shown").length;
            return (
              <article class={`obs-feed-card kind-${item.kind}${item.isToday ? " is-today" : ""}`}>
                <div class="obs-feed-head">
                  <button
                    type="button"
                    class="obs-feed-author"
                    onClick={() => onJumpSeat(
                      item.seat,
                      item.kind === "post" ? "board" : "talk",
                      item.kind === "post" ? `board:${item.seat}` : (item.messageId ?? null),
                    )}
                  >
                    <i class="obs-swatch" style={`background:${item.colorCss}`} />
                    <b>{item.displayName}</b>
                  </button>
                  {item.kind === "post" ? (
                    <span class="obs-feed-tag post">Board v{item.version ?? 1}</span>
                  ) : item.broadcast ? (
                    <span class="obs-feed-tag bcast">→ All</span>
                  ) : (
                    <span class="obs-feed-tag direct">
                      → {(item.toSeats ?? []).slice(0, 2).map(agentName).join(", ")}
                      {(item.toSeats?.length ?? 0) > 2 ? ` +${item.toSeats!.length - 2}` : ""}
                    </span>
                  )}
                  <span class="obs-feed-day">
                    {item.kind === "post" ? (item.isToday ? `published d${item.day}` : `active d${item.day}`) : `d${item.day}`}
                  </span>
                </div>
                <p class={`obs-feed-text${!expanded && isLong ? " obs-clamp-3" : ""}`}>{cleanEllipsis(item.text)}</p>
                <div class="obs-feed-foot">
                  {item.kind === "post" ? (
                    <span class="obs-feed-meta">👁 {pluralize(item.readers?.length ?? 0, "reader")}</span>
                  ) : (
                    <span class="obs-feed-meta">
                      {item.byPolicy ? "Policy" : "Direct"}
                      {provedCount > 0
                        ? ` · Verified (${provedCount})`
                        : deliveryStates.length > 0
                          ? ` · ${formatDeliveryLabel(deliveryStates[0], false, item.broadcast)}`
                          : ""}
                    </span>
                  )}
                  <div class="obs-feed-actions">
                    {(item.kind === "post" || item.messageId) && (
                      <button
                        type="button"
                        class="obs-feed-btn"
                        onClick={() => onJumpSeat(
                          item.seat,
                          item.kind === "post" ? "board" : "talk",
                          item.kind === "post" ? `board:${item.seat}` : (item.messageId ?? null),
                        )}
                        title={item.kind === "post"
                          ? `Focus ${item.displayName}'s Board Post`
                          : `Focus this message in ${item.displayName}'s Talk tab`}
                      >
                        Focus
                      </button>
                    )}
                    {isLong && (
                      <button type="button" class="obs-feed-btn" onClick={() => toggleExpand(item.key)}>
                        {expanded ? "Collapse" : "Show full"}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>
    </aside>
  );
}

/** Compact guild emblem derived from an agent's real dominant economic specialization. */
function guildRoleGlyph(specialization?: string | null): string {
  const s = (specialization ?? "").toLowerCase();
  if (s.includes("kiln") || s.includes("brick") || s.includes("clay") || s.includes("mason")) return "⚒";
  if (s.includes("farm") || s.includes("baker") || s.includes("grain") || s.includes("bread")) return "🌾";
  if (s.includes("wine") || s.includes("vine") || s.includes("vint")) return "🍷";
  if (s.includes("flax") || s.includes("cloth") || s.includes("weav")) return "🧵";
  if (s.includes("wood") || s.includes("timber") || s.includes("join") || s.includes("furn")) return "🪵";
  if (s.includes("guild") || s.includes("civic") || s.includes("citadel") || s.includes("compound")) return "🏛";
  return "⚖";
}

/** Live Overhead MMO Comic Speech Bubbles anchored above talking agents' glowing 3D pawns. */
function SpeechBubblesLayer({
  visibleBubbles,
  policyCountBySeat,
  agentBySeat,
  identityMap,
  onClickBubble,
}: {
  visibleBubbles: readonly SpeechBubbleAnchor[];
  policyCountBySeat: ReadonlyMap<string, number>;
  agentBySeat: ReadonlyMap<string, AgentDistrictData>;
  identityMap: ReadonlyMap<string, AgentColorIdentity>;
  onClickBubble: (bubble: SpeechBubbleAnchor) => void;
}) {
  if (!visibleBubbles.length) return null;

  const formatToLabel = (raw: string): string => {
    const m = raw.match(/^(→\s*)(Agent-\d+|S\d+)(.*)$/i);
    if (!m) return raw;
    const targetIdent = identityMap.get(m[2]!);
    return targetIdent ? `${m[1]}${targetIdent.nickname}${m[3]}` : raw;
  };

  return (
    <div class="obs-bubbles-layer" aria-label="Agent Speech Bubbles">
      {visibleBubbles.map((b) => {
        const ag = agentBySeat.get(b.seat);
        const ident = identityMap.get(b.seat);
        const speakerName = ident?.nickname ?? b.displayName;
        const dotColor = ident?.baseHex ?? b.colorCss;
        const isAwake = ag ? ag.awake : true;
        return (
          <button
            key={`${b.seat}-${b.day}-${b.kind}`}
            type="button"
            class={`obs-speech-bubble kind-${b.kind}${b.isToday ? " today" : " recent"}${isAwake ? " is-awake" : " is-asleep"}`}
            style={`transform:translate3d(${b.x.toFixed(1)}px,${b.y.toFixed(1)}px,0) translate(-50%,-100%);--sb-accent:${dotColor}`}
            onClick={() => onClickBubble(b)}
            title={`${b.displayName} (${speakerName})${ag ? ` · ${deriveCanonicalCitizenRole(ag)} · ${isAwake ? "Awake" : "Asleep"}` : ""} · Open Citizen Folio`}
          >
            <div class="sb-head">
              <i class={`sb-dot${isAwake ? " awake" : " asleep"}`} style={`background:${dotColor}`} />
              <b>{speakerName}</b>
              <span class="sb-seat">{b.displayName}</span>
              <span class={`sb-to kind-${b.kind}`}>{formatToLabel(b.toLabel)}</span>
              {!b.isToday && <em class="sb-day">Day {b.day}</em>}
            </div>
            <div class="sb-text">
              {cleanEllipsis(b.text)}
              {b.moreCount > 0 && <span class="sb-more">+{b.moreCount}</span>}
            </div>
            <i class="sb-tail" aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}


/** Full-Width Two-Act Interactive Log-Scaled Milestone Scrubber (Act I: Swarm Era 1 to 100 | Act II: Autonomous Machine 100→400). */
function TimelineScrubTrack({
  sourceId,
  currentDay,
  totalDays,
  timeline,
  milestones = [],
  playing,
  disabled = false,
  resetKey,
  finalScore,
  afterlifeLastDay,
  afterlifeLastScore,
  afterlifeRegime,
  afterlifeStallVerified,
  afterlifeSeries,
  afterlifeLoad,
  afterlifeDay,
  onScrubDay,
  onScrubAfterlifeDay,
  onRetryAfterlife,
  onOpenAfterlife,
}: {
  sourceId: string;
  currentDay: number;
  totalDays: number;
  timeline: readonly TimelineDayPoint[];
  milestones?: readonly TimelineMilestone[];
  playing: boolean;
  disabled?: boolean;
  resetKey?: string;
  finalScore?: number;
  afterlifeLastDay?: number | null;
  afterlifeLastScore?: number;
  afterlifeRegime?: AfterlifeRegime;
  afterlifeStallVerified?: boolean;
  afterlifeSeries?: AfterlifeSeries | null;
  afterlifeLoad?: AfterlifeLoadState;
  afterlifeDay?: number | null;
  onScrubDay: (day: number) => void;
  onScrubAfterlifeDay?: (day: number) => void;
  onRetryAfterlife?: () => void;
  onOpenAfterlife?: () => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const afterTrackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const afterDraggingRef = useRef(false);
  const dragRectRef = useRef<{ left: number; width: number } | null>(null);
  const afterDragRectRef = useRef<{ left: number; width: number } | null>(null);
  const lastEmitDayRef = useRef<number | null>(null);
  const pendingDayRef = useRef<number | null>(null);
  const lastEmitTsRef = useRef<number>(0);
  const scrubTimerRef = useRef<number | null>(null);
  const lastAfterEmitDayRef = useRef<number | null>(null);
  const onScrubDayRef = useRef(onScrubDay);
  onScrubDayRef.current = onScrubDay;
  const onScrubAfterlifeDayRef = useRef(onScrubAfterlifeDay);
  onScrubAfterlifeDayRef.current = onScrubAfterlifeDay;
  const [hoverState, setHoverState] = useState<{ day: number; pct: number; milestone?: TimelineMilestone } | null>(null);
  const [afterHover, setAfterHover] = useState<{ day: number; pct: number } | null>(null);

  const flushAct1Scrub = useCallback((day: number) => {
    if (scrubTimerRef.current !== null) {
      window.clearTimeout(scrubTimerRef.current);
      scrubTimerRef.current = null;
    }
    pendingDayRef.current = null;
    if (lastEmitDayRef.current === day) return;
    lastEmitDayRef.current = day;
    lastEmitTsRef.current = performance.now();
    onScrubDayRef.current(day);
  }, []);

  const scheduleAct1Scrub = useCallback((day: number) => {
    if (day === lastEmitDayRef.current && pendingDayRef.current === null) return;
    const cached = isResearchDayCached(sourceId, day);
    if (cached) {
      const elapsed = performance.now() - lastEmitTsRef.current;
      if (elapsed >= 80) {
        flushAct1Scrub(day);
        return;
      }
      pendingDayRef.current = day;
      if (scrubTimerRef.current === null) {
        scrubTimerRef.current = window.setTimeout(() => {
          scrubTimerRef.current = null;
          const target = pendingDayRef.current;
          if (target !== null) flushAct1Scrub(target);
        }, Math.max(16, 80 - elapsed));
      }
      return;
    }
    // Uncached Act I day (can be 50+ MB JSONL on Day 90-100): debounce 180ms while dragging
    // so dragging across 1..100 NEVER piles up dozens of 55 MB fetches, then flush immediately on pointerup!
    pendingDayRef.current = day;
    if (scrubTimerRef.current !== null) window.clearTimeout(scrubTimerRef.current);
    scrubTimerRef.current = window.setTimeout(() => {
      scrubTimerRef.current = null;
      const target = pendingDayRef.current;
      if (target !== null) flushAct1Scrub(target);
    }, 180);
  }, [sourceId, flushAct1Scrub]);

  const endAct1Drag = useCallback((el?: HTMLDivElement | null, pointerId?: number) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    dragRectRef.current = null;
    const pending = pendingDayRef.current;
    if (pending !== null) flushAct1Scrub(pending);
    else if (scrubTimerRef.current !== null) {
      window.clearTimeout(scrubTimerRef.current);
      scrubTimerRef.current = null;
    }
    lastEmitDayRef.current = null;
    if (el && pointerId !== undefined && el.hasPointerCapture(pointerId)) {
      try { el.releasePointerCapture(pointerId); } catch { /* ignore */ }
    }
    setHoverState(null);
  }, [flushAct1Scrub]);

  const endAct2Drag = useCallback((el?: HTMLDivElement | null, pointerId?: number) => {
    if (!afterDraggingRef.current) return;
    afterDraggingRef.current = false;
    afterDragRectRef.current = null;
    lastAfterEmitDayRef.current = null;
    if (el && pointerId !== undefined && el.hasPointerCapture(pointerId)) {
      try { el.releasePointerCapture(pointerId); } catch { /* ignore */ }
    }
    setAfterHover(null);
  }, []);

  // Clear hover preview cleanly on run switch, day commit, lens switch, modal open, or blur so tooltips NEVER stick!
  useEffect(() => {
    if (!draggingRef.current) setHoverState(null);
    if (!afterDraggingRef.current) setAfterHover(null);
  }, [currentDay, afterlifeDay, resetKey]);

  useEffect(() => {
    setHoverState(null);
    setAfterHover(null);
    draggingRef.current = false;
    afterDraggingRef.current = false;
    dragRectRef.current = null;
    afterDragRectRef.current = null;
    lastEmitDayRef.current = null;
    pendingDayRef.current = null;
    lastAfterEmitDayRef.current = null;
    if (scrubTimerRef.current !== null) {
      window.clearTimeout(scrubTimerRef.current);
      scrubTimerRef.current = null;
    }
    const clearHover = () => {
      endAct1Drag();
      endAct2Drag();
      setHoverState(null);
      setAfterHover(null);
    };
    window.addEventListener("blur", clearHover);
    return () => {
      window.removeEventListener("blur", clearHover);
      if (scrubTimerRef.current !== null) {
        window.clearTimeout(scrubTimerRef.current);
        scrubTimerRef.current = null;
      }
    };
  }, [sourceId, totalDays, endAct1Drag, endAct2Drag]);

  const safeTotal = Math.max(1, totalDays);
  const clampedDay = Math.max(1, Math.min(safeTotal, currentDay));
  const inAfterlife = afterlifeDay != null && afterlifeDay > safeTotal;
  const visualAct1Day = draggingRef.current && hoverState ? hoverState.day : clampedDay;
  const playheadPct = inAfterlife && !draggingRef.current
    ? 100
    : (safeTotal <= 1 ? 0 : ((visualAct1Day - 1) / (safeTotal - 1)) * 100);
  const hasAfterlifeAct = !!afterlifeLastDay && afterlifeLastDay > safeTotal;
  const maxAfterDay = hasAfterlifeAct ? afterlifeLastDay! : safeTotal;
  const visualAfterDay = afterDraggingRef.current && afterHover ? afterHover.day : afterlifeDay;
  const afterPlayheadPct = inAfterlife && hasAfterlifeAct && visualAfterDay != null
    ? Math.max(0, Math.min(100, ((visualAfterDay - safeTotal) / Math.max(1, maxAfterDay - safeTotal)) * 100))
    : 0;

  const lookupPoint = useCallback((day: number): TimelineDayPoint | null => {
    if (!timeline.length) return null;
    let best = timeline[0]!;
    let bestDiff = Math.abs(best.day - day);
    for (const p of timeline) {
      const diff = Math.abs(p.day - day);
      if (diff < bestDiff) { best = p; bestDiff = diff; }
    }
    return best;
  }, [timeline]);

  const validAfterlife = useMemo(
    () => (isValidAfterlifeSeries(afterlifeSeries) ? afterlifeSeries : null),
    [afterlifeSeries],
  );
  const afterlifeInvalid = Boolean(afterlifeSeries && !validAfterlife);

  const lookupAfterPoint = useCallback((day: number) => {
    const pts = validAfterlife?.points;
    if (!pts?.length) return null;
    return pts.find((p) => p.day === day) ?? null;
  }, [validAfterlife]);

  const computeFromClientX = useCallback((clientX: number, rectOverride?: { left: number; width: number } | null): { day: number; pct: number } => {
    const rect = rectOverride ?? (draggingRef.current && dragRectRef.current ? dragRectRef.current : trackRef.current?.getBoundingClientRect());
    if (!rect) return { day: clampedDay, pct: playheadPct };
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return { day: dayFromScrubRatio(ratio, safeTotal), pct: ratio * 100 };
  }, [clampedDay, playheadPct, safeTotal]);

  const computeAfterFromClientX = useCallback((clientX: number, rectOverride?: { left: number; width: number } | null): { day: number; pct: number } => {
    const rect = rectOverride ?? (afterDraggingRef.current && afterDragRectRef.current ? afterDragRectRef.current : afterTrackRef.current?.getBoundingClientRect());
    if (!rect) return { day: Math.min(maxAfterDay, safeTotal + 1), pct: 0 };
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const span = Math.max(1, maxAfterDay - safeTotal);
    const day = Math.max(safeTotal + 1, Math.min(maxAfterDay, safeTotal + Math.max(1, Math.round(ratio * span))));
    return { day, pct: ratio * 100 };
  }, [safeTotal, maxAfterDay]);

  const afterCurve = useMemo(() => {
    const pts = validAfterlife?.points;
    if (!pts || pts.length < 2 || !hasAfterlifeAct) return null;
    const W = 280, H = 28, PY = 3;
    const logs = pts.map((p) => Math.log10(Math.max(1, p.score)));
    const minL = Math.min(...logs);
    const maxL = Math.max(minL + 0.15, Math.max(...logs));
    const step = Math.max(1, Math.floor(pts.length / 70));
    const sampled = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
    const span = Math.max(1, maxAfterDay - safeTotal);
    const xOf = (d: number) => Math.max(0, Math.min(1, (d - safeTotal) / span)) * W;
    const yOf = (s: number) => H - PY - ((Math.log10(Math.max(1, s)) - minL) / (maxL - minL)) * (H - PY * 2 - 2);
    const line = sampled.map((p) => `${xOf(p.day).toFixed(1)},${yOf(p.score).toFixed(1)}`).join(" ");
    const area = `0,${H} ${line} ${xOf(sampled[sampled.length - 1]!.day).toFixed(1)},${H}`;
    return { W, H, line, area };
  }, [validAfterlife, hasAfterlifeAct, safeTotal, maxAfterDay]);

  const curve = useMemo(() => {
    const W = 1000, H = 28, PY = 3;
    const pts = timeline.length >= 2
      ? timeline
      : [
        { day: 1, score: 1, wealth: 0, buildingsValue: 0, workers: 0, policies: 0, ordersSettled: 0, refusals: 0 },
        { day: safeTotal, score: 1, wealth: 0, buildingsValue: 0, workers: 0, policies: 0, ordersSettled: 0, refusals: 0 },
      ];
    const positiveScores = pts.map((p) => Math.max(1, p.score));
    const minLog = Math.log10(Math.min(...positiveScores));
    const maxLog = Math.max(minLog + 0.25, Math.log10(Math.max(...positiveScores)));
    const xOf = (d: number) => safeTotal <= 1 ? 0 : ((Math.max(1, Math.min(safeTotal, d)) - 1) / (safeTotal - 1)) * W;
    // Always log-scaled so Days 1-80 show vivid compounding instead of a flat line on the floor!
    const yOf = (s: number) => {
      const ls = Math.log10(Math.max(1, s));
      const t = Math.max(0, Math.min(1, (ls - minLog) / (maxLog - minLog)));
      return H - PY - t * (H - PY * 2 - 2);
    };
    const line = pts.map((p) => `${xOf(p.day).toFixed(1)},${yOf(p.score).toFixed(1)}`).join(" ");
    const area = `${xOf(pts[0]!.day).toFixed(1)},${H} ${line} ${xOf(pts[pts.length - 1]!.day).toFixed(1)},${H}`;
    const milestones = pts.filter((p) => p.milestone).slice(0, 12).map((p) => xOf(p.day));
    const tickStep = safeTotal > 60 ? 10 : safeTotal > 25 ? 5 : 1;
    const ticks: number[] = [];
    for (let d = tickStep; d < safeTotal; d += tickStep) ticks.push(xOf(d));
    return { W, H, line, area, milestones, ticks, hasData: timeline.length >= 2 };
  }, [timeline, safeTotal]);

  const hoverPoint = hoverState ? lookupPoint(hoverState.day) : null;
  const effectiveAfterRegime = afterlifeSeries
    ? (afterlifeSeries.regime === "stalled" && !afterlifeSeries.stallVerified ? "incomplete" : afterlifeSeries.regime)
    : effectiveRunAfterlifeRegime({ afterlifeRegime, afterlifeStallVerified });
  const regBadge = formatRegimeBadge(effectiveAfterRegime, afterlifeLastDay);
  const afterlifeErrored = afterlifeLoad?.status === "error";
  const afterlifeMissing = afterlifeLoad?.status === "missing" && hasAfterlifeAct;
  const afterlifeUnavailable = afterlifeErrored || afterlifeMissing;

  return (
    <div class={`obs-two-act-wrap${hasAfterlifeAct ? " has-afterlife" : ""}`}>
      <div
        ref={trackRef}
        class={`obs-scrub-track${!playing ? " paused" : ""}${disabled ? " is-disabled" : ""}`}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled ? "true" : undefined}
        aria-label="Simulation Timeline Scrubber (Act I: Swarm Era)"
        aria-valuemin={1}
        aria-valuemax={safeTotal}
        aria-valuenow={clampedDay}
        aria-valuetext={`Day ${clampedDay} of ${safeTotal}`}
        onPointerDown={(e) => {
          if (disabled || e.button !== 0) return;
          const r = e.currentTarget.getBoundingClientRect();
          dragRectRef.current = { left: r.left, width: Math.max(1, r.width) };
          draggingRef.current = true;
          lastEmitDayRef.current = null;
          e.currentTarget.setPointerCapture(e.pointerId);
          const next = computeFromClientX(e.clientX, dragRectRef.current);
          setHoverState(next);
          if (isResearchDayCached(sourceId, next.day)) {
            flushAct1Scrub(next.day);
          } else {
            scheduleAct1Scrub(next.day);
          }
        }}
        onPointerMove={(e) => {
          if (disabled) return;
          if (draggingRef.current && (e.buttons & 1) === 0) {
            endAct1Drag(e.currentTarget, e.pointerId);
            return;
          }
          const next = computeFromClientX(e.clientX);
          setHoverState(next);
          if (draggingRef.current) scheduleAct1Scrub(next.day);
        }}
        onPointerUp={(e) => {
          endAct1Drag(e.currentTarget, e.pointerId);
        }}
        onLostPointerCapture={() => {
          endAct1Drag();
        }}
        onPointerCancel={() => { endAct1Drag(); }}
        onPointerLeave={() => { if (!draggingRef.current) setHoverState(null); }}
        onMouseLeave={() => { if (!draggingRef.current) setHoverState(null); }}
        onBlur={() => { endAct1Drag(); }}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); onScrubDay(Math.max(1, clampedDay - 1)); }
          else if (e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); onScrubDay(Math.min(safeTotal, clampedDay + 1)); }
          else if (e.key === "Home") { e.preventDefault(); e.stopPropagation(); onScrubDay(1); }
          else if (e.key === "End") { e.preventDefault(); e.stopPropagation(); onScrubDay(safeTotal); }
        }}
      >
        <svg class="obs-scrub-svg" viewBox={`0 0 ${curve.W} ${curve.H}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <clipPath id="obsScrubPastClip">
              <rect x="0" y="0" width={((playheadPct / 100) * curve.W).toFixed(1)} height={curve.H} />
            </clipPath>
          </defs>
          {curve.ticks.map((x) => (
            <line x1={x.toFixed(1)} x2={x.toFixed(1)} y1={curve.H - 5} y2={curve.H} stroke="rgba(148,163,184,0.28)" stroke-width="1.4" />
          ))}
          {curve.hasData && (
            <>
              <polygon points={curve.area} fill="rgba(148, 163, 184, 0.12)" />
              <polyline fill="none" stroke="rgba(148, 163, 184, 0.42)" stroke-width="1.6" points={curve.line} />
            </>
          )}
          {curve.hasData ? (
            <g clip-path="url(#obsScrubPastClip)">
              <polygon points={curve.area} fill={playing ? "rgba(56, 189, 248, 0.28)" : "rgba(224, 116, 64, 0.24)"} />
              <polyline fill="none" stroke={playing ? "#38bdf8" : "#f59e0b"} stroke-width="2.2" points={curve.line} />
            </g>
          ) : (
            <rect
              x="0"
              y={curve.H - 6}
              width={((playheadPct / 100) * curve.W).toFixed(1)}
              height="6"
              fill={playing ? "rgba(56, 189, 248, 0.45)" : "rgba(224, 116, 64, 0.45)"}
            />
          )}
          {curve.milestones.map((x) => (
            <rect x={(x - 1.5).toFixed(1)} y="1" width="3" height="4.5" rx="1" fill="#fbbf24" opacity="0.88" />
          ))}
        </svg>

        {/* Named Act I Recorded Milestone Pins (Castle L1-L3, 100k, 1M, Monuments) */}
        {milestones.slice(0, 10).map((m) => {
          const pct = safeTotal <= 1 ? 0 : ((Math.max(1, Math.min(safeTotal, m.day)) - 1) / (safeTotal - 1)) * 100;
          return (
            <button
              key={`${m.day}-${m.kind}-${m.title}`}
              type="button"
              class="obs-milestone-pin"
              style={`left:${pct.toFixed(2)}%`}
              title={`Day ${m.day} · ${m.title}: ${m.detail}`}
              aria-label={`Jump to milestone Day ${m.day}: ${m.title}`}
              onPointerDown={(e) => { e.stopPropagation(); }}
              onMouseEnter={() => setHoverState({ day: m.day, pct, milestone: m })}
              onFocus={() => setHoverState({ day: m.day, pct, milestone: m })}
              onMouseLeave={() => { if (!draggingRef.current) setHoverState(null); }}
              onBlur={() => setHoverState(null)}
              onClick={(e) => { e.stopPropagation(); onScrubDay(m.day); }}
            />
          );
        })}

        {/* Distinct Preview Hover Tooltip (auto-clears on pointer leave, commit, or blur) */}
        {hoverState && hoverState.day >= 1 && hoverState.day <= safeTotal && (
          <>
            <div class="obs-scrub-hover-line" style={`left:${hoverState.pct.toFixed(2)}%`} />
            <div
              class="obs-scrub-tooltip"
              style={`left:${Math.max(10, Math.min(90, hoverState.pct)).toFixed(2)}%`}
            >
              <em>{hoverState.milestone ? hoverState.milestone.title : "Preview"}</em>
              <b>Day {hoverState.day}</b>
              {hoverState.milestone ? (
                <span>· {hoverState.milestone.detail}</span>
              ) : hoverPoint && (
                <>
                  <span>· Score <b>{fmtStat(hoverPoint.score)}</b></span>
                  {hoverPoint.policies > 0 && <span>· {hoverPoint.policies} policies</span>}
                </>
              )}
            </div>
          </>
        )}

        <div class="obs-scrub-head" style={`left:${playheadPct.toFixed(2)}%`}>
          <span class="obs-scrub-cap" />
        </div>
      </div>

      {/* Act II: Interactive Autonomous Machine Continuation Scrubber (Days 100 -> 400 · 0 LLM calls) */}
      {hasAfterlifeAct && (
        <>
          <div class="obs-act-divider" title="Day 100 · Agents leave; 0 LLM calls from Day 101 onward">
            <span>D{safeTotal}</span>
          </div>
          <div
            ref={afterTrackRef}
            class={`obs-afterlife-act${inAfterlife ? " is-active" : ""}${disabled ? " is-disabled" : ""}`}
            role="slider"
            tabIndex={disabled ? -1 : 0}
            aria-disabled={disabled ? "true" : undefined}
            aria-label={`Act II: Autonomous Machine Continuation (Days ${safeTotal} to ${maxAfterDay}, 0 LLM calls)`}
            aria-valuemin={safeTotal}
            aria-valuemax={maxAfterDay}
            aria-valuenow={inAfterlife ? Math.max(safeTotal, Math.min(maxAfterDay, afterlifeDay!)) : safeTotal}
            aria-valuetext={inAfterlife ? `Machine Day ${afterlifeDay} of ${maxAfterDay}` : `Machine ${safeTotal} to ${maxAfterDay}`}
            title={`Act II: Autonomous Machine Continuation (Days ${safeTotal} → ${maxAfterDay}, 0 LLM calls). Click or drag to inspect real machine-only score progression while 3D stays honestly at Day ${safeTotal}.`}
            onPointerDown={(e) => {
              if (disabled || e.button !== 0) return;
              const r = e.currentTarget.getBoundingClientRect();
              afterDragRectRef.current = { left: r.left, width: Math.max(1, r.width) };
              afterDraggingRef.current = true;
              lastAfterEmitDayRef.current = null;
              e.currentTarget.setPointerCapture(e.pointerId);
              const next = computeAfterFromClientX(e.clientX, afterDragRectRef.current);
              setAfterHover(next);
              if (onScrubAfterlifeDay) {
                lastAfterEmitDayRef.current = next.day;
                onScrubAfterlifeDay(next.day);
              } else {
                onOpenAfterlife?.();
              }
            }}
            onPointerMove={(e) => {
              if (disabled) return;
              if (afterDraggingRef.current && (e.buttons & 1) === 0) {
                endAct2Drag(e.currentTarget, e.pointerId);
                return;
              }
              const next = computeAfterFromClientX(e.clientX);
              setAfterHover(next);
              if (afterDraggingRef.current && onScrubAfterlifeDay && next.day !== lastAfterEmitDayRef.current) {
                lastAfterEmitDayRef.current = next.day;
                onScrubAfterlifeDay(next.day);
              }
            }}
            onPointerUp={(e) => {
              endAct2Drag(e.currentTarget, e.pointerId);
            }}
            onLostPointerCapture={() => {
              endAct2Drag();
            }}
            onPointerCancel={() => { endAct2Drag(); }}
            onPointerLeave={() => { if (!afterDraggingRef.current) setAfterHover(null); }}
            onMouseLeave={() => { if (!afterDraggingRef.current) setAfterHover(null); }}
            onBlur={() => { endAct2Drag(); }}
            onKeyDown={(e) => {
              if (disabled || !onScrubAfterlifeDay) return;
              const cur = inAfterlife ? afterlifeDay! : safeTotal + 1;
              const target = act2SliderKeyTarget(e.key, cur, safeTotal, maxAfterDay);
              if (!target) return;
              e.preventDefault();
              e.stopPropagation();
              if (target.kind === "act1") onScrubDay(target.day);
              else onScrubAfterlifeDay(target.day);
            }}
          >
            {afterlifeUnavailable ? (
              <span class="af-top">
                <b class="af-lbl">Machine {safeTotal} to {Math.max(400, maxAfterDay)}</b>
                <em class="af-reg reg-stalled">{afterlifeMissing ? "Missing (404)" : "Unavailable"}</em>
              </span>
            ) : (() => {
              const chip = formatDockMachineChipBadge(
                {
                  finalScore,
                  afterlifeLastDay,
                  afterlifeLastScore,
                  afterlifeRegime,
                  afterlifeStallVerified,
                },
                afterlifeSeries,
              );
              const chipEndDay = !chip.isValid || (!chip.stallVerified && chip.isIncomplete)
                ? Math.max(400, chip.targetDay || 400)
                : (chip.lastDay ?? maxAfterDay);
              return (
                <span class="af-top">
                  <b class="af-lbl">Machine {safeTotal} to {chipEndDay}</b>
                  <em class={`af-reg ${chip.cls}`}>{chip.text}</em>
                </span>
              );
            })()}
            {/* Dedicated 12px lower sparkline + scrubber track · cursor line NEVER crosses text! */}
            <div class="obs-after-track">
              {afterlifeUnavailable ? (
                <span class="obs-after-track-msg">{afterlifeMissing ? "Continuation missing (404)" : "Continuation unavailable"}</span>
              ) : afterlifeInvalid ? (
                <span class="obs-after-track-msg">
                  {formatValidationReason((afterlifeSeries as MaybeValidatedSeries | null)?.malformedReason)}
                </span>
              ) : (
                <>
                  {afterCurve && (
                    <svg class="obs-after-svg" viewBox={`0 0 ${afterCurve.W} ${afterCurve.H}`} preserveAspectRatio="none" aria-hidden="true">
                      <polygon points={afterCurve.area} fill="rgba(16, 185, 129, 0.16)" />
                      <polyline fill="none" stroke="rgba(52, 211, 153, 0.8)" stroke-width="1.6" stroke-dasharray="4 2" points={afterCurve.line} />
                    </svg>
                  )}
                  {inAfterlife && (
                    <div class="obs-after-head" style={`left:${afterPlayheadPct.toFixed(2)}%`} />
                  )}
                </>
              )}
            </div>
            {afterHover && !afterlifeUnavailable && validAfterlife && (
              <div class="obs-scrub-tooltip after-tip" style={`left:${Math.max(12, Math.min(88, afterHover.pct)).toFixed(2)}%`}>
                <em>Preview</em>
                <b>Machine Day {afterHover.day}</b>
                {(() => {
                  const pt = lookupAfterPoint(afterHover.day);
                  return pt ? <span>· Score <b>{formatCompact(pt.score)}</b></span> : <span>· Score <b>…</b></span>;
                })()}
              </div>
            )}
          </div>
          {(afterlifeUnavailable || afterlifeInvalid) && onRetryAfterlife ? (
            <button
              type="button"
              class="obs-act2-end-btn obs-act2-retry-btn"
              onClick={onRetryAfterlife}
              title={afterlifeInvalid ? "Reload continuation data" : "Retry loading continuation data"}
              aria-label={afterlifeInvalid ? "Reload continuation data" : "Retry loading continuation data"}
            >
              {afterlifeInvalid ? "Reload" : "Retry"}
            </button>
          ) : onScrubAfterlifeDay && (
            <button
              type="button"
              class="obs-act2-end-btn"
              onClick={() => onScrubAfterlifeDay(maxAfterDay)}
              title={`Jump to final recorded Machine Day ${maxAfterDay}`}
              aria-label={`Jump to End (Day ${maxAfterDay})`}
            >
              {(afterlifeSeries ? afterlifeSeries.stallVerified === true : afterlifeStallVerified === true) || maxAfterDay < 400
                ? `End (D${maxAfterDay})`
                : "End"}
            </button>
          )}
        </>
      )}
    </div>
  );
}





interface ProjectedOverlayStore {
  labels: ProjectedLabel[];
  bubbles: SpeechBubbleAnchor[];
  arcCallout: ProjectedOverlayArcCallout | null;
  listeners: Set<() => void>;
}

function createProjectedOverlayStore(): ProjectedOverlayStore {
  return { labels: [], bubbles: [], arcCallout: null, listeners: new Set() };
}

function notifyProjectedOverlayStore(store: ProjectedOverlayStore) {
  for (const fn of store.listeners) fn();
}

function ProjectedOverlaysHost(props: {
  store: ProjectedOverlayStore;
  showLabels: boolean;
  showSpeechBubbles: boolean;
  cinema: boolean;
  infoOpen: boolean;
  effectiveAfterlifeDay: number | null;
  selectedSeat: string | null;
  suppressUnselectedOverlays: boolean;
  hideLegacyLandmarks?: boolean;
  suppressSelectedBubble: boolean;
  suppressBubbleSeat?: string | null;
  vw: number;
  vh: number;
  hudSafeOpts: {
    hasLegend: boolean;
    hasInspector: boolean;
    hasModal: boolean;
    leftRailWidth: number;
    hasSideDrawer: boolean;
    splitDividerX: number | undefined;
    legendWidth: number;
    legendHeight: number;
  };
  policyCountBySeat: Map<string, number>;
  frame: ResearchDayFrame | null;
  liveSeatTags?: ReadonlyMap<string, string> | null;
  levelPreviewOverride?: number | null;
  labelLiftPx?: number;
  onJumpToSeat: (seat: string, tab?: CharacterCardTab, focusMsgId?: string | null) => void;
  onSelectCitadel?: () => void;
  onDismissArcCallout?: () => void;
}) {
  const {
    store,
    showLabels,
    showSpeechBubbles,
    cinema,
    infoOpen,
    effectiveAfterlifeDay,
    selectedSeat,
    suppressUnselectedOverlays,
    hideLegacyLandmarks = false,
    suppressSelectedBubble,
    suppressBubbleSeat = null,
    vw,
    vh,
    hudSafeOpts,
    policyCountBySeat,
    frame,
    liveSeatTags = null,
    levelPreviewOverride = null,
    labelLiftPx = 0,
    onJumpToSeat,
    onSelectCitadel,
    onDismissArcCallout,
  } = props;
  void levelPreviewOverride;
  const [, setVersion] = useState(0);

  useEffect(() => {
    const bump = () => setVersion((v) => (v + 1) & 0x7fffffff);
    store.listeners.add(bump);
    return () => {
      store.listeners.delete(bump);
    };
  }, [store]);

  const [focusedLabelId, setFocusedLabelId] = useState<string | null>(null);
  const [hoveredLabelId, setHoveredLabelId] = useState<string | null>(null);
  const labels = store.labels;
  const bubbles = store.bubbles;
  const arcCallout = !cinema && !hudSafeOpts.hasModal ? store.arcCallout : null;

  const identityMap = useMemo(() => (frame ? buildAgentIdentityMap(frame.agents) : new Map()), [frame]);
  const agentBySeat = useMemo(() => {
    const m = new Map<string, AgentDistrictData>();
    if (frame) {
      for (const a of frame.agents) m.set(a.seat, a);
    }
    return m;
  }, [frame]);

  // CONSENSUS P0-1: 0 unsolicited speech bubbles at rest!
  // Render a clean speech callout ONLY for the currently hovered or selected citizen,
  // and SUPPRESS whenever Messages tab is open in East Folio or a major overlay is open.
  const rawSpeechSeat =
    suppressUnselectedOverlays
      ? null
      : hoveredLabelId ?? (!suppressSelectedBubble ? selectedSeat : null);
  const activeSpeechSeat =
    rawSpeechSeat && suppressBubbleSeat && rawSpeechSeat === suppressBubbleSeat ? null : rawSpeechSeat;

  const visibleBubbles =
    showSpeechBubbles && !cinema && !infoOpen && effectiveAfterlifeDay == null && activeSpeechSeat && bubbles.length > 0
      ? filterSpeechBubbles(
          bubbles.filter((b) => b.seat === activeSpeechSeat),
          vw,
          vh,
          { ...hudSafeOpts, maxCount: 1 },
        )
      : [];
  const activeBubbleSeats = visibleBubbles.length > 0 ? new Set(visibleBubbles.map((b) => b.seat)) : null;

  // CONSENSUS P0-1: Cap resting citizen nameplates to at most 3 calm plates (top 3 by wealth + hovered/selected)
  // in BOTH Act I and Act II; in 3D Score Bar mode, display crisp Agent + Score labels on EVERY visible bar with gentle vertical nudging instead of blank towers!
  const visibleLabels = (() => {
    if (!showLabels || cinema || labels.length === 0) return [] as ProjectedLabel[];
    const hasScoreBars = labels.some((l) => l.wealth != null);
    const candidates: Array<{ l: ProjectedLabel; prio: number; w: number; h: number; isPinned: boolean; isScoreBar: boolean }> = [];
    for (const l of labels) {
      const isScoreBar = l.wealth != null;
      if (isScoreBar) {
        // Keep score bar labels visible across the full 3D canvas outside modals, HUD header, bottom dock, and open left Score card
        if (!l.visible || hudSafeOpts.hasModal) continue;
        if (l.x < 52 || l.x > vw - 52 || l.y < 64 || l.y > vh - 102) continue;
        if (hudSafeOpts.hasLegend && l.x < 332 && l.y < 368) continue;
        if (hudSafeOpts.hasInspector && l.x > vw - 404 - 52) continue;
      } else {
        if (!isLabelInHudSafeZone(l, vw, vh, hudSafeOpts)) continue;
      }
      const isAgent = l.kind === "agent";
      if (!isAgent && !isScoreBar && hideLegacyLandmarks) continue;
      const isPinned = Boolean(l.selected || focusedLabelId === l.id || hoveredLabelId === l.id);
      if (isAgent && suppressUnselectedOverlays && !isPinned) continue;
      if (isAgent && activeBubbleSeats !== null && activeBubbleSeats.has(l.id)) continue;

      const ident = isAgent ? identityMap.get(l.id) : undefined;
      const ag = isAgent ? agentBySeat.get(l.id) : undefined;
      const mainText = isScoreBar && l.kind === "castle" ? "TOTAL" : (ident?.nickname ?? l.text);
      const mainLen = mainText.length;
      const seatLen = isAgent && isPinned ? l.text.length : 0;
      const polW = isAgent && isPinned && l.policyCount && l.policyCount > 0 ? 44 : 0;
      const valTextLen = isScoreBar ? (l.wealth! > 0 ? fmtStat(l.wealth!).length + 1 : 1) : 0;
      const w = isScoreBar
        ? Math.min(188, Math.max(78, mainLen * 6.4 + valTextLen * 6.8 + seatLen * 6.0 + 30))
        : Math.min(220, Math.max(76, (mainLen + seatLen) * 6.6 + polW + 24 + (l.change != null ? 68 : 0)));
      const h = isScoreBar ? 22 : 24;
      const wealthRankScore = isScoreBar
        ? Math.min(55_000, Math.max(0, l.wealth ?? 0))
        : ag
          ? Math.min(40_000, Math.max(0, ag.wealth))
          : 0;
      const prio =
        (isPinned ? 100_000 : 0) +
        (!isAgent ? 80_000 : 0) +
        (l.change != null ? Math.min(50000, Math.abs(l.change)) : wealthRankScore) +
        (l.policyCount ?? 0) * 5;
      candidates.push({ l, prio, w, h, isPinned, isScoreBar });
    }
    candidates.sort((a, b) => b.prio - a.prio);

    const occupied: Array<{ x1: number; y1: number; x2: number; y2: number }> = visibleBubbles.map((b) => ({
      x1: b.x - 115,
      y1: b.y - 68,
      x2: b.x + 115,
      y2: b.y + 4,
    }));
    const padX = hasScoreBars ? 3 : 6;
    const padY = hasScoreBars ? 2 : 5;
    const maxUnpinnedAgents = suppressUnselectedOverlays ? 0 : hasScoreBars ? 48 : labels.some((l) => l.change != null) ? 9 : 3;
    let unpinnedAgentCount = 0;
    const accepted: ProjectedLabel[] = [];
    const nudgeOffsets = [0, -24, 24, -48, 48];
    for (const c of candidates) {
      if (c.l.kind === "agent" && !c.isPinned && unpinnedAgentCount >= maxUnpinnedAgents) continue;
      let placedY = c.l.y;
      let fits = false;
      const tries = c.isScoreBar ? nudgeOffsets : [0];
      for (const dy of tries) {
        const cy = c.l.y + dy;
        if (cy < 68 || cy > vh - 104) continue;
        const rect = {
          x1: c.l.x - c.w * 0.5 - padX,
          y1: cy - c.h - padY,
          x2: c.l.x + c.w * 0.5 + padX,
          y2: cy + padY,
        };
        const overlaps = occupied.some(
          (o) => rect.x1 < o.x2 && rect.x2 > o.x1 && rect.y1 < o.y2 && rect.y2 > o.y1,
        );
        if (!overlaps || c.isPinned) {
          occupied.push(rect);
          placedY = cy;
          fits = true;
          break;
        }
      }
      if (!fits) continue;
      accepted.push(placedY === c.l.y ? c.l : { ...c.l, y: placedY });
      if (c.l.kind === "agent" && !c.isPinned) unpinnedAgentCount++;
    }
    return accepted;
  })();

  return (
    <>
      {visibleLabels.length > 0 && (
        <div class="obs-labels-layer" aria-label="District Nameplates">
          {visibleLabels.map((l) => {
            const isAgent = l.kind === "agent";
            const isCastle = l.kind === "castle";
            const isScoreBar = l.wealth != null;
            const ag = isAgent ? agentBySeat.get(l.id) : undefined;
            const ident = isAgent ? identityMap.get(l.id) : undefined;
            const isExpanded = Boolean(l.selected || hoveredLabelId === l.id || focusedLabelId === l.id);
            const seatTag = isAgent && isExpanded ? l.text : null;
            const labelText = isScoreBar && isCastle ? "Total" : l.text;
            const showNameText = !isScoreBar || !isAgent || isExpanded;
            const scoreBadge =
              isScoreBar
                ? isCastle
                  ? fmtStat(l.wealth!)
                  : l.wealth! > 0
                    ? `+${fmtStat(l.wealth!)}`
                    : "0"
                : null;
            const hoverTitle = isScoreBar
              ? isAgent
                ? `${ident?.nickname ?? l.text} (${l.text}) · Score added: +${l.wealth!.toLocaleString("en-US")}${ag ? ` · ${deriveCanonicalCitizenRole(ag)}` : ""} · click to inspect`
                : `Total city score: ${l.wealth!.toLocaleString("en-US")}`
              : isAgent
                ? `${l.text} (${ident?.nickname ?? l.text})${ag ? ` · ${deriveCanonicalCitizenRole(ag)}` : ""} · ${l.awake ? "Awake" : "Asleep"}${l.policyCount ? ` · ${l.policyCount} pol` : ""} · click to inspect`
                : `${labelText}${l.subtext ? ` · ${l.subtext}` : ""}`;
            const isClickable = isAgent || (isCastle && Boolean(onSelectCitadel));
            return (
              <button
                key={l.id}
                type="button"
                class={`obs-nameplate kind-${l.kind}${isScoreBar ? " is-score-bar" : ""}${l.selected ? " selected" : ""}${isExpanded ? " is-expanded" : ""}${l.awake === false ? " asleep" : ""}`}
                data-citadel-level={isCastle && frame ? resolveRecordedCastleLevel(frame) : undefined}
                style={`transform:translate3d(${l.x.toFixed(1)}px,${(l.y - (isAgent && !isScoreBar && labelLiftPx > 0 ? labelLiftPx : 0)).toFixed(1)}px,0) translate(-50%,-100%)`}
                onClick={() => {
                  if (isAgent) onJumpToSeat(l.id);
                  else if (isCastle) onSelectCitadel?.();
                }}
                onFocus={() => { if (isAgent) setFocusedLabelId(l.id); }}
                onBlur={() => { if (isAgent) setFocusedLabelId((cur) => (cur === l.id ? null : cur)); }}
                onMouseEnter={() => { if (isAgent) setHoveredLabelId(l.id); }}
                onMouseLeave={() => { if (isAgent) setHoveredLabelId((cur) => (cur === l.id ? null : cur)); }}
                disabled={!isClickable}
                title={hoverTitle}
                aria-label={hoverTitle}
              >
                <i class="np-bar" style={`background:${isScoreBar && l.kind === "castle" ? "var(--foreground)" : (ident?.baseHex ?? l.colorCss)}`} />
                {showNameText && <span class="np-text">{(isAgent && liveSeatTags?.get(l.id)) || (ident?.nickname ?? labelText)}</span>}
                {scoreBadge != null && <span class="np-value">{scoreBadge}</span>}
                {l.change != null && <strong class="district-delta" style={{background:l.colorCss}}>{l.subtext}</strong>}
              </button>
            );
          })}
        </div>
      )}

      {visibleBubbles.length > 0 && (
        <SpeechBubblesLayer
          visibleBubbles={visibleBubbles}
          policyCountBySeat={policyCountBySeat}
          agentBySeat={agentBySeat}
          identityMap={identityMap}
          onClickBubble={(bubble) => {
            const msgId = findMessageIdForBubble(frame, bubble);
            onJumpToSeat(bubble.seat, bubble.kind === "post" ? "board" : "talk", msgId);
          }}
        />
      )}

      {arcCallout && (() => {
        const { arc, sx, sy, pinned } = arcCallout;
        const swatchHex = `#${arc.colorHex.toString(16).padStart(6, "0")}`;
        const fromIdent = identityMap.get(arc.fromSeat);
        const toIdent = identityMap.get(arc.toSeat);
        const fromLabel = fromIdent ? `${fromIdent.nickname} (${arc.fromName})` : arc.fromName;
        const toLabel = toIdent ? `${toIdent.nickname} (${arc.toName})` : arc.toName;
        const fromShort = fromIdent?.nickname ?? arc.fromName;
        const toShort = toIdent?.nickname ?? arc.toName;
        const kindBadge = arc.broken
          ? "Broken"
          : arc.kind === "trade"
            ? "Trade"
            : arc.kind === "policies"
              ? "Policy"
              : "Signal";
        const jumpTab: CharacterCardTab =
          arc.kind === "policies" ? "policies" : arc.kind === "signals" ? "signals" : "talk";
        const canFocusFrom = arc.fromSeat !== "castle" && arc.fromSeat !== "harbor";
        const canFocusTo = arc.toSeat !== "castle" && arc.toSeat !== "harbor";
        return (
          <div
            class={`obs-arc-callout${pinned ? " is-pinned" : ""}${arc.broken ? " is-broken" : ""}`}
            style={`left:${sx}px;top:${sy}px;--arc-accent:${swatchHex}`}
            role={pinned ? "dialog" : "status"}
            aria-label={`${fromLabel} to ${toLabel}: ${arc.summary}`}
          >
            <div class="oac-head">
              <i class="oac-dot" style={`background:${swatchHex}`} aria-hidden="true" />
              <span class="oac-route" title={`${fromLabel} → ${toLabel}`}>
                <b>{fromShort}</b>
                <span class="oac-arrow" aria-hidden="true">→</span>
                <b>{toShort}</b>
              </span>
              <span class={`oac-badge kind-${arc.broken ? "broken" : arc.kind}`}>{kindBadge}</span>
              {pinned && (
                <button
                  type="button"
                  class="oac-close"
                  onClick={() => onDismissArcCallout?.()}
                  aria-label="Dismiss corridor readout"
                  title="Dismiss (Esc)"
                >
                  ×
                </button>
              )}
            </div>
            <div class="oac-summary">{arc.summary}</div>
            {pinned ? (
              <div class="oac-actions">
                {canFocusFrom && (
                  <button
                    type="button"
                    class="oac-action-btn"
                    onClick={() => {
                      onDismissArcCallout?.();
                      onJumpToSeat(arc.fromSeat, jumpTab);
                    }}
                  >
                    Open {fromShort}
                  </button>
                )}
                {canFocusTo && (
                  <button
                    type="button"
                    class="oac-action-btn"
                    onClick={() => {
                      onDismissArcCallout?.();
                      onJumpToSeat(arc.toSeat, jumpTab);
                    }}
                  >
                    Open {toShort}
                  </button>
                )}
              </div>
            ) : (
              <div class="oac-hint">Click route to inspect</div>
            )}
          </div>
        );
      })()}
    </>
  );
}

export function PrototypeApp() {
  const initMetaRef = useRef<ReturnType<typeof initialPanelAndEraFromSearch> | null>(null);
  if (!initMetaRef.current) initMetaRef.current = initialPanelAndEraFromSearch(location.search);
  const [roomMenuOpen, setRoomMenuOpen] = useState(false);
  const roomBar = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!roomMenuOpen) return;
    const dismiss = (event: PointerEvent) => {
      if (!roomBar.current?.contains(event.target as Node)) setRoomMenuOpen(false);
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [roomMenuOpen]);
  const [screen, setScreen] = useState<Screen>(() => screenFromSearch(location.search));
  const [explorerMode, setExplorerMode] = useState<"hub" | "world" | "research">(detectInitialExplorerMode);
  const [researchFindingId, setResearchFindingId] = useState<string | null>(() => new URLSearchParams(location.search).get("finding"));
  const roomRef = useRef(screen);
  roomRef.current = screen;
  const [presented, setPresented] = useState<ResearchDayFrame | null>(null);
  const [story,setStory] = useState(() => {
    const requested = getEpisodeById(new URLSearchParams(location.search).get("ep"));
    return requested?.status === "playable" ? requested : DEFAULT_EPISODE;
  });
  const [researchRoute,setResearchRoute] = useState<ResearchRoute>(() => {
    const params = new URLSearchParams(location.search);
    return {finding:params.get("finding"),tab:params.get("tab"),chapter:params.get("chapter"),part:Number(params.get("part")) || 1};
  });
  const researchRequest = useRef<ResearchRoute | null>(null);
  const [researchReturn,setResearchReturn] = useState<ResearchReturn | null>(null);
  const [returnTo, setReturnTo] = useState(() => safeReturnPath(location.search));
  const researchLightsOut = useRef(false);
  const [liveGameBridge, setLiveGameBridge] = useState<LiveGameBridge | null>(null);
  const outsideExplore = (screen !== "explore" || explorerMode !== "world") && !(screen === "swarm" && liveGameBridge);
  const cityCovered = cityIsCovered(screen, explorerMode);
  const [liveSeatTags, setLiveSeatTags] = useState<ReadonlyMap<string, string> | null>(null);
  const [detectedLiveGameId, setDetectedLiveGameId] = useState<string | null>(null);
  const isLiveGameActive = Boolean(
    (liveGameBridge && liveGameBridge.game.state !== "STOPPED") ||
      (screen === "swarm" && detectedLiveGameId != null),
  );
  const [entry] = useState(() => ({ ...parseShareLinkUrl(location.pathname + location.search), inspect: new URLSearchParams(location.search).has("agent") }));
  const [state,setState]=useState<ObservatoryState>(() => {
    const initial = restoreDisplay(initialObservatoryStateFromSearch(location.search), location.search);
    initial.soundFeedback = soundscape.isEnabled();
    if (screen === "explore" && explorerMode === "world") {
      const fast = resolveFastEntry(location.search);
      if (fast) {
        return { ...initial, sourceId: fast.sourceId, day: fast.day };
      }
    }
    if (!["tutorial","watch","research","swarm"].includes(screen)) return initial;
    return {
      ...initial,
      sourceId: "auto",
      day: screen === "watch" || screen === "tutorial" ? 1 : story.day,
      view: screen === "watch" && entry.pose ? initial.view : "city",
      playing: false,
      splitCompare: false,
      selectedSeat: null,
      atmospherePreset: "dawn_rise",
      livingCity: true,
    };
  });
  const [hoverScore,setHoverScore]=useState<string|null>(null);
  const [displaySaved,setDisplaySaved]=useState(true);
  useEffect(()=>{
    if (screen === "explore") setDisplaySaved(storeDisplay(state));
  },[screen,state.graphics,state.renderDistance,state.atmospherePreset,state.livingCity,state.cinematicLens,
    state.showLabels,state.showSpeechBubbles,state.showAgentPawns,state.soundFeedback]);
  const [runs, setRuns] = useState<RunOption[]>([]);
  const [frame, setFrame] = useState<ResearchDayFrame | null>(null);
  // Keep the renderer alive through later run changes and recoverable load errors.
  const [sceneRequested, setSceneRequested] = useState(false);
  const [loading, setLoading] = useState(true);
  const overlayStoreRef = useRef<ProjectedOverlayStore | null>(null);
  if (!overlayStoreRef.current) overlayStoreRef.current = createProjectedOverlayStore();
  const [telemetry, setTelemetry] = useState<ObservatoryTelemetry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogSettled, setCatalogSettled] = useState(false);
  const [catalogRetryNonce, setCatalogRetryNonce] = useState(0);
  // BOOT-1 / Wave 3: Skip cold `/runs.json` (up to 1,788ms stall!) & `/cities/registry.json` on eligible direct worlds
  // AND guided Research (`?mode=research`, which already reads `bench-registry.json`). Load lazily on Archive / Studio / Hub.
  const [catalogRequested, setCatalogRequested] = useState<boolean>(() => {
    if (screen !== "explore") return true;
    const q = new URLSearchParams(location.search);
    if (q.get("panel") === "archive" || q.get("panel") === "findings") return true;
    if (explorerMode === "research") return false;
    if (explorerMode !== "world") return true;
    return !resolveFastEntry(location.search);
  });
  const [loadError, setLoadError] = useState<{ runId: string; day: number; message: string } | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [searchFocused, setSearchFocused] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [scoresOpen, setScoresOpen] = useState(() => screen === "explore" && initMetaRef.current?.panel === "economy");
  const [achievementsOpen, setAchievementsOpen] = useState(false);
  const lastFolioPageRef = useRef<FolioPage>("citizens");
  const [archiveOpen, setArchiveOpen] = useState(() => screen === "explore" && initMetaRef.current?.panel === "archive");
  const [figure, setFigure] = useState<number | null>(() => (screen === "research" && entry.figure != null ? entry.figure : null));
  const [atlasSearch, setAtlasSearch] = useState("");

  useEffect(() => { if (!archiveOpen) setAtlasSearch(""); }, [archiveOpen]);
  const [mapKeyOpen, setMapKeyOpen] = useState(true);
  const [tourIdx, setTourIdx] = useState(-1);
  const [cinemaToastFaded, setCinemaToastFaded] = useState(false);
  const [scoresTab, setScoresTab] = useState<ObservatoryModalTab>("overview");
  const [railMenu, setRailMenu] = useState<"none" | "lenses" | "display" | "settings">("none");
  const [chronicleDetail, setChronicleDetail] = useState<ChronicleDetailLevel>("important");
  const [clickSfxEnabled, setClickSfxEnabled] = useState<boolean>(true);
  const [musicVolume, setMusicVolume] = useState<number>(() => soundscape.getVolume());
  const [ambienceVolume, setAmbienceVolume] = useState<number>(() => getAmbientSfxVolume());
  const [hubSection, setHubSection] = useState<HubSection | null>(null);
  const [hubOpenChats, setHubOpenChats] = useState(false);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const [hoveredPolicyId, setHoveredPolicyId] = useState<string | null>(null);
  const [railRightInsetPx, setRailRightInsetPx] = useState(0);
  const [seatDirectoryOpen, setSeatDirectoryOpen] = useState(false);
  const folioPage: FolioPage | null = achievementsOpen
    ? "achievements"
    : scoresOpen
      ? "economy"
      : seatDirectoryOpen
        ? "citizens"
        : (hubSection ?? null);
  if (folioPage !== null) lastFolioPageRef.current = folioPage;
  const [lensStats, setLensStats] = useState<LensStats | null>(null);
  const [scoreScale, setScoreScale] = useState<ScoreScaleInfo | null>(null);
  const [east, setEast] = useState<EastSheetState>(() =>
    state.view === "agents"
      ? { mode: state.selectedSeat ? "agent" : "all", collapsed: !state.selectedSeat }
      : state.selectedSeat
        ? { mode: "agent", collapsed: false }
        : { mode: null, collapsed: false },
  );
  const eastRef = useRef<EastSheetState>(east);
  eastRef.current = east;
  const [lastSelectedSeat, setLastSelectedSeat] = useState<string | null>(state.selectedSeat);
  useEffect(() => {
    if (state.selectedSeat) setLastSelectedSeat(state.selectedSeat);
  }, [state.selectedSeat]);
  const curtainOverlayRef = useRef<CurtainOverlayHandle | null>(null);
  const liveFpsRef = useRef<number>(60);
  const previewRafRef = useRef<number | null>(null);
  const pendingPreviewFrameRef = useRef<ResearchDayFrame | null>(null);
  const [productionOpen, setProductionOpen] = useState(
    () => Boolean(initMetaRef.current?.productionOpen || initMetaRef.current?.rivalParam),
  );
  const [selectedRivalId, setSelectedRivalId] = useState<string | null>(() => {
    const r = initMetaRef.current?.rivalParam;
    if (!r) return null;
    if (r === RIVAL_ALL_LABS_ID || r.toLowerCase() === "top3") return RIVAL_ALL_LABS_ID;
    return null;
  });
  const pendingUrlRivalRef = useRef<string | null>(initMetaRef.current?.rivalParam ?? null);
  const rivalOptionsRef = useRef<RivalComparisonRun[]>([]);
  const [rivalAct1BySource, setRivalAct1BySource] = useState<Record<string, readonly { day: number; score: number }[]>>({});
  const [rivalLoading, setRivalLoading] = useState(false);
  const sharedStory = screen === "explore" ? STORY_BEAT_IDS.findIndex(id => id === entry.beat) : -1;
  const [storyActive, setStoryActive] = useState(sharedStory >= 0);
  const [storyBeatIdx, setStoryBeatIdx] = useState(Math.max(0, sharedStory));
  const [storyAuto, setStoryAuto] = useState(false);
  const [runStudioOpen, setRunStudioOpen] = useState(false);
  const [liveDockOpen, setLiveDockOpen] = useState(false);
  const [dockExpanded, setDockExpanded] = useState(false);
  const [followAgentCam, setFollowAgentCam] = useState(false);
  const [runnerCaps, setRunnerCaps] = useState<RunnerCapabilities>(STATIC_FALLBACK_CAPABILITIES);
  const [runnerJobs, setRunnerJobs] = useState<RunnerJobInfo[]>([]);
  const [followingLive, setFollowingLive] = useState(true);
  const [liveOverride, setLiveOverride] = useState<{
    sourceId: string;
    committedDays: number;
    targetDays: number;
    live: boolean;
  } | null>(null);
  const pendingAutoWatchRunIdRef = useRef<string | null>(null);
  const pendingAfterlifeRunRef = useRef<string | null>(null);
  const followingLiveRef = useRef(followingLive);
  followingLiveRef.current = followingLive;
  const curtainDraggingRef = useRef(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [craftOpen, setCraftOpen] = useState(false);
  const prevCityTierRef = useRef<{ sourceId: string; tier: number } | null>(null);
  const [brassToast, setBrassToast] = useState<{
    key: number;
    eyebrow: string;
    title: string;
    detail?: string;
    accentHex?: string;
  } | null>(null);
  const brassToastTimerRef = useRef<number | null>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [summaryCopied, setSummaryCopied] = useState(false);
  const [bibtexCopied, setBibtexCopied] = useState(false);
  const [sharePrOpen, setSharePrOpen] = useState(false);
  const [studioCardBusy, setStudioCardBusy] = useState(false);
  const [skylineActive, setSkylineActive] = useState<boolean>(() => Boolean(initMetaRef.current?.skylineZoom));
  const [activeCameraPreset, setActiveCameraPreset] = useState<ShowcaseCameraPreset | null>(null);
  const [studyOpen, setStudyOpen] = useState(false);
  const [vessel, setVessel] = useState<import("./harbor-ships").VesselObservation|null>(null);
  const [livingEntity, setLivingEntity] = useState<PickedLivingEntity|null>(null);
  const livingEntityRef = useRef<PickedLivingEntity|null>(null);
  livingEntityRef.current = livingEntity;
  useEffect(() => {
    if (state.selectedSeat || state.selectedBuilding) setLivingEntity(null);
  }, [state.selectedSeat, state.selectedBuilding]);
  useEffect(()=>setClickSfxMuted(!state.soundFeedback),[state.soundFeedback]);
  useEffect(()=>{
    if(state.view!=="city" || state.playing || state.splitCompare || state.selectedSeat ||
        state.selectedBuilding || state.selectedCartId) setVessel(null);
  },[state.view,state.selectedSeat,state.selectedBuilding,state.selectedCartId,state.playing,state.splitCompare]);
  useEffect(()=>setVessel(null),[state.day,frame?.sourceId]);
  const [cameraMenu,setCameraMenu] = useState(false);
  const welcomeTourTimersRef = useRef<number[]>([]);
  const [cacheResetTick, setCacheResetTick] = useState(0);

  // ── Wave 3 Director, Chronicle, Opening Title, Day-100 Ceremony, Highlight Reel, Follow POV & Audio ──
  const [audioEnabled, setAudioEnabled] = useState<boolean>(() => soundscape.isEnabled());
  const [directorMode, setDirectorMode] = useState<DirectorMode>("free");
  const [autoCamera, setAutoCamera] = useState<boolean>(false);
  const [activeAutoChronicleId, setActiveAutoChronicleId] = useState<string | null>(null);
  const visibleChronicleEventsRef = useRef<readonly ChronicleEventItem[]>([]);
  const autoChronicleIndexRef = useRef<number>(0);
  const lastTopChronicleIdRef = useRef<string | null>(null);
  const advanceAutoChronicleRef = useRef<() => void>(() => {});
  const autoCameraRef = useRef<boolean>(false);
  autoCameraRef.current = autoCamera;
  const [directorYieldSec, setDirectorYieldSec] = useState(0);
  const [followedSeat, setFollowedSeat] = useState<string | null>(null);
  const [chronicleLog, setChronicleLog] = useState<StoryBeat[]>([]);
  const [chronicleVisible, setChronicleVisible] = useState<Array<{ beat: StoryBeat; expiresAt: number }>>([]);
  const [chronicleLogOpen, setChronicleLogOpen] = useState(false);
  const [doorReady, setDoorReady] = useState(() => !isArriving());
  // Sprint 2: Physical Expanding Button-Board Dock, Filter-Persistent Bottom-Left Legend, First-Class Custom Filter & 4K Cinema Runtime
  const [dockOpen, setDockOpen] = useState(false);
  const [legendFilter, setLegendFilter] = useState<LegendFilterState>(() => ({
    activeView: state.view,
    filterEnabled: state.view !== "city",
    legendOpen: state.view !== "city" && !entry.from,
    lastNonCityView: state.view !== "city" ? state.view : "trade",
  }));
  const [customFilter, setCustomFilter] = useState<CustomFilterConfig>(() => ({
    ...DEFAULT_CUSTOM_FILTER,
    enabled: state.view === "custom",
  }));
  const [cinemaRenderActive, setCinemaRenderActive] = useState<boolean>(() => {
    try {
      const sp = new URLSearchParams(location.search);
      return sp.get("cinema") === "1" || sp.get("cinema") === "true";
    } catch {
      return false;
    }
  });
  const [cinemaTitleCards, setCinemaTitleCards] = useState<ActiveTitleCard[]>([]);
  const [cinemaBrandOverlay, setCinemaBrandOverlay] = useState<CinemaBrandOverlayState>({
    intro: null,
    outro: null,
    watermark: false,
  });
  const [cinemaCurtainHairline, setCinemaCurtainHairline] = useState(true);
  const [activeCausalSlice, setActiveCausalSlice] = useState<{
    seat: string;
    kind: "wake" | "policies" | "carts" | "outcome";
  } | null>(null);
  const telemetryRef = useRef<ObservatoryTelemetry | null>(null);
  telemetryRef.current = telemetry;
  const chronicleLogRef = useRef<StoryBeat[]>([]);
  chronicleLogRef.current = chronicleLog;

  if (typeof window !== "undefined") {
    const nextCount = (window.__ERIDU_RENDER_COUNT__ ?? 0) + 1;
    window.__ERIDU_RENDER_COUNT__ = nextCount;
    (window as unknown as { __ERIDU_APP_RENDER_COUNT?: number }).__ERIDU_APP_RENDER_COUNT = nextCount;
  }
  const [lastThoughtState, setLastThoughtState] = useState<{
    agentCount: number;
    totalPolicies: number;
    day: number;
    hasContinuation: boolean;
  } | null>(null);
  const [reelCaption, setReelCaption] = useState<{ day: number; title: string; id: string } | null>(null);
  const [branchVeilUrl, setBranchVeilUrl] = useState<string | null>(null);
  const [branchTitleCard, setBranchTitleCard] = useState<{
    title: string;
    accent: string;
    stats: string;
  } | null>(null);
  const [, setPreviewRunId] = useState<string | null>(null);
  const [prevFollowFrame, setPrevFollowFrame] = useState<ResearchDayFrame | null>(null);

  const directorStateRef = useRef<DirectorState>(
    createDirectorState({
      mode: "free",
      speed: state.speed,
      reducedMotion:
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    }),
  );
  const prevBeatFrameRef = useRef<ResearchDayFrame | null>(null);
  const trailingCartCountsRef = useRef<number[]>([]);
  const knownGuildSeatsRef = useRef<Set<string>>(new Set());
  const lastLeaderSeatRef = useRef<string | null>(null);
  const prevAfterlifeDayRef = useRef<number | null>(null);
  const ceremonyShownRunsRef = useRef<Set<string>>(new Set());
  const ceremonyTimerRef = useRef<number | null>(null);
  const branchVeilTimerRef = useRef<number | null>(null);
  const branchCardTimerRef = useRef<number | null>(null);
  const pendingBranchPoseRef = useRef<{ sourceId: string; pose: number[] } | null>(null);
  const initialFlightRanRef = useRef(false);
  const lastThoughtActiveRef = useRef(false);
  lastThoughtActiveRef.current = lastThoughtState !== null;
  const lastChaseSeatRef = useRef<string | null>(null);
  const prevFollowYieldRef = useRef<number>(0);
  const reelActiveRef = useRef(false);
  const reelSavedPositionRef = useRef<{ day: number; afterlifeDay: number | null } | null>(null);

  useEffect(() => {
    const unsub = soundscape.subscribe((on) => {
      setAudioEnabled(on);
      coastalAmbienceSfx.setMuted(!on);
    });
    return () => {
      unsub();
      soundscape.setAmbientActive(false);
      coastalAmbienceSfx.setMuted(true);
    };
  }, []);

  const handleToggleAudio = useCallback(() => {
    const next = soundscape.toggle();
    setAudioEnabled(next);
    setState((prev) => ({ ...prev, soundFeedback: next }));
    try {
      window.localStorage.setItem("eridu.audio.userMuted", next ? "0" : "1");
    } catch {
      // ignore storage errors
    }
  }, []);
  const [theme, setTheme] = useState<"dark" | "light">(() => {
    // The script in index.html has already read the saved choice or the system theme.
    return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  });
  const toggleTheme = useCallback(() => {
    setTheme((t) => {
      const next = t === "dark" ? "light" : "dark";
      try {
        window.localStorage.setItem("eridu.atlas.theme", next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  const [leftDrawer, setLeftDrawer] = useState<"none" | "agents" | "board">("none");
  const [characterInitialTab, setCharacterInitialTab] = useState<CharacterCardTab>("trace");
  const [eastFolioTab, setEastFolioTab] = useState<EastFolioTab>("activity");
  const [focusMessageId, setFocusMessageId] = useState<string | null>(null);
  const [timeline, setTimeline] = useState<TimelineDayPoint[]>([]);
  const [afterlifeLoad, setAfterlifeLoad] = useState<AfterlifeLoadState>({ status: "idle", series: null });
  const [afterlifeRetryNonce, setAfterlifeRetryNonce] = useState(0);
  const [sharedAfterlifeByRun, setSharedAfterlifeByRun] = useState<Record<string, AfterlifeSeries>>({});
  const [failedAfterlifeByRun, setFailedAfterlifeByRun] = useState<Record<string, UnavailableContinuationInfo>>({});
  const afterlifeSeries = afterlifeLoad.status === "ok" ? afterlifeLoad.series : null;
  const [afterlifeDay, setAfterlifeDay] = useState<number | null>(() => screen === "watch" ? null : initMetaRef.current?.machineDay ?? null);
  const [clampedNotice, setClampedNotice] = useState<string | null>(null);
  const [corpusNotice, setCorpusNotice] = useState<string | null>(null);
  const [endOfRun, setEndOfRun] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const isScrubbingRef = useRef(false);
  isScrubbingRef.current = isScrubbing;
  /** How far through the Act I day the visitor scrubbed (timeline lane or intraday clock). Any other change of day starts at dawn. */
  const [intraday, setIntraday] = useState<{ sourceId: string; day: number; frac: number } | null>(null);
  const dayFrac = intraday && afterlifeDay == null && intraday.sourceId === state.sourceId && intraday.day === state.day ? intraday.frac : 0;
  const lastAct1AdvanceTsRef = useRef(0);
  const afterlifeSeriesRef = useRef<AfterlifeSeries | null>(afterlifeSeries);
  afterlifeSeriesRef.current = afterlifeSeries;
  const afterlifeLoadStatusRef = useRef<AfterlifeLoadState["status"]>(afterlifeLoad.status);
  afterlifeLoadStatusRef.current = afterlifeLoad.status;
  const [selectedCartSnap, setSelectedCartSnap] = useState<{ cart: CartTrip; dayCaptured: number } | null>(null);
  const [viewport, setViewport] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== "undefined" ? window.innerWidth : 1440,
    h: typeof window !== "undefined" ? window.innerHeight : 900,
  }));
  const shellRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const prevSourceRef = useRef<string>(state.sourceId);
  const afterlifeDayRef = useRef<number | null>(afterlifeDay);
  afterlifeDayRef.current = afterlifeDay;

  // Unified single-publisher safe area (§6.3 + Sprint 5 §3.3):
  // Map gets full width back whenever the East sheet is collapsed to its top-right tab.
  const allAgentsSheetExpanded = state.view === "agents" && east.mode === "all" && !east.collapsed;
  const agentSheetExpanded = Boolean(state.selectedSeat && !east.collapsed);
  const eastSheetOpenNow = Boolean(
    !outsideExplore &&
    !lastThoughtState &&
    hubSection === null &&
    (allAgentsSheetExpanded ||
      agentSheetExpanded ||
      vessel ||
      studyOpen ||
      cameraMenu ||
      state.selectedBuilding ||
      state.selectedCartId ||
      livingEntity),
  );
  const westLegendOpenNow = Boolean(
    legendFilter.legendOpen &&
    !(state.view === "agents" && viewport.w >= 900) &&
    hubSection === null &&
    railMenu === "none" &&
    !seatDirectoryOpen &&
    !outsideExplore &&
    !lastThoughtState &&
    !(viewport.w < 900 && (eastSheetOpenNow || dockOpen)),
  );

  useEffect(() => {
    const dock = dockRef.current;
    const shell = shellRef.current;
    if (!shell) return;
    const sync = () => {
      const dockH = dock ? Math.ceil(dock.getBoundingClientRect().height) : 68;
      const topNav = shell.querySelector<HTMLElement>(".room-bar, .rf-topnav");
      const navH = topNav ? Math.ceil(topNav.getBoundingClientRect().bottom) : 0;
      const topNavBottom = topNav ? navH + 10 : 14;
      const stageEl = shell.querySelector<HTMLElement>(".etd-stage");
      const stageH = stageEl ? Math.ceil(stageEl.getBoundingClientRect().height) : (productionOpen ? 236 : 0);
      const eastEl = shell.querySelector<HTMLElement>(".ui-inspector-frame, .obs-inspector");
      const eastRect = eastEl?.getBoundingClientRect();
      const measuredEastW = eastRect && eastRect.width > 10 && eastRect.height > 10 ? Math.ceil(eastRect.width) : 0;
      const westLegendEl = shell.querySelector<HTMLElement>(".eridu-south-legend.is-open");
      const westLegendRect = westLegendEl?.getBoundingClientRect();
      const westLegendH = westLegendRect && westLegendRect.height > 10 ? Math.ceil(westLegendRect.height) : 0;
      const chrEl = shell.querySelector<HTMLElement>(".chr-panel");
      const chrRect = chrEl?.getBoundingClientRect();
      const chrLeftInset = chrRect && chrRect.width > 10 && chrRect.height > 10 ? Math.ceil(chrRect.right + 8) : 0;
      const published = publishSafeArea(
        shell,
        sceneRef.current as (MountedObservatoryScene & {
          setViewOffsetPx?: (rightInsetPx: number) => void;
        }) | null,
        {
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
          navHeightPx: navH > 0 ? navH : 44,
          topNavBottomPx: topNavBottom,
          dockHeightPx: dockH > 0 ? dockH : 68,
          stageHeightPx: stageH,
          eastSheetOpen: eastSheetOpenNow,
          westLegendOpen: westLegendOpenNow,
          measuredEastWidthPx: measuredEastW,
          westLegendHeightPx: westLegendH,
          extraBottomPx: productionOpen ? Math.max(296, dockH + stageH + 20) : window.innerWidth < 900 ? dockH + 68 : 0,
          extraRightPx: Math.max(runStudioOpen ? 464 : 0, liveDockOpen || dockExpanded ? 436 : 0,
            eastSheetOpenNow && agentSheetExpanded && window.innerWidth >= 900 ? 392 : 0),
          extraLeftPx: screen === "tutorial" && window.innerWidth >= 900 ? 400 + 48 : Math.max(hubSection !== null ? 440 : 0, chrLeftInset),
          cinema: state.cinema,
        },
      );
      setRailRightInsetPx((prev) => (prev === published.eastWidth ? prev : published.eastWidth));
    };
    sync();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(sync);
    if (dock) ro.observe(dock);
    const topNav = shell.querySelector<HTMLElement>(".room-bar, .rf-topnav");
    if (topNav) ro.observe(topNav);
    const mo = typeof MutationObserver !== "undefined" ? new MutationObserver(sync) : null;
    if (mo) mo.observe(shell, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    return () => {
      ro.disconnect();
      mo?.disconnect();
    };
  }, [
    state.cinema,
    screen,
    doorReady,
    afterlifeDay,
    frame?.sourceId,
    hubSection,
    viewport.w,
    viewport.h,
    eastSheetOpenNow,
    westLegendOpenNow,
    productionOpen,
    runStudioOpen,
    liveDockOpen,
    dockExpanded,
    sceneRequested,
  ]);

  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Auto-fade Clean HUD whisper toast cleanly after 2.0s so creator captures are 100% spotless
  useEffect(() => {
    if (!state.cinema) {
      setCinemaToastFaded(false);
      return undefined;
    }
    setCinemaToastFaded(false);
    const t = window.setTimeout(() => setCinemaToastFaded(true), 2000);
    return () => window.clearTimeout(t);
  }, [state.cinema]);

  const openEconomyModal = useCallback((tab: ObservatoryModalTab = "overview") => {
    setScoresTab(tab);
    setScoresOpen(true);
    setArchiveOpen(false);
    setInfoOpen(false);
    setShareOpen(false);
    setCraftOpen(false);
    setHubSection(null);
    setAchievementsOpen(false);
    setRailMenu("none");
    setDockOpen(false);
    setSeatDirectoryOpen(false);
  }, []);

  const openArchiveModal = useCallback(() => {
    setCatalogRequested(true);
    setArchiveOpen(true);
    setScoresOpen(false);
    setInfoOpen(false);
    setShareOpen(false);
    setCraftOpen(false);
    setHubSection(null);
    setAchievementsOpen(false);
    setRailMenu("none");
    setDockOpen(false);
    setSeatDirectoryOpen(false);
  }, []);

  const openNewRunStudio = useCallback(() => {
    setRunStudioOpen(true);
    setArchiveOpen(false);
    setScoresOpen(false);
    setInfoOpen(false);
    setShareOpen(false);
    setCraftOpen(false);
    setHubSection(null);
    setAchievementsOpen(false);
    setRailMenu("none");
    setDockOpen(false);
    setSeatDirectoryOpen(false);
  }, []);

  const toggleHubSection = useCallback((section: HubSection, openChats = false) => {
    setRailMenu("none");
    setScoresOpen(false);
    setArchiveOpen(false);
    setInfoOpen(false);
    setShareOpen(false);
    setCraftOpen(false);
    setLeftDrawer("none");
    setDockOpen(false);
    setHubOpenChats(openChats);
    // The full dossier still opens directly from the focused card.
    if (section === "citizens") {
      setHubSection(null);
      setSeatDirectoryOpen((cur) => {
        const next = !cur;
        if (next && typeof window !== "undefined" && window.innerWidth < 900) {
          setLegendFilter((lf) => ({ ...lf, legendOpen: false }));
        }
        return next;
      });
      return;
    }
    setSeatDirectoryOpen(false);
    setAchievementsOpen(false);
    setHubSection(cur => cur === section ? null : section);
  }, []);

  /** Unified 7-page Folio navigation seam (Sprint 8 Phase 0 · consumed by Tracks A, B, and C). */
  const openFolioPage = useCallback((page: FolioPage | null) => {
    setRailMenu("none");
    setArchiveOpen(false);
    setInfoOpen(false);
    setShareOpen(false);
    setCraftOpen(false);
    setLeftDrawer("none");
    setDockOpen(false);
    setHubOpenChats(false);
    if (page === null) {
      setAchievementsOpen(false);
      setScoresOpen(false);
      setSeatDirectoryOpen(false);
      setHubSection(null);
      return;
    }
    lastFolioPageRef.current = page;
    setAchievementsOpen(page === "achievements");
    setScoresOpen(page === "economy");
    setSeatDirectoryOpen(page === "citizens");
    setHubSection(
      page === "board" || page === "messages" || page === "policies" || page === "trade"
        ? page
        : null,
    );
  }, []);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<MountedObservatoryScene | null>(null);
  // A jump to another day starts it at dawn. The scene learns the new fraction without moving the walkers.
  useEffect(() => {
    sceneRef.current?.setDayProgress?.(dayFrac);
  }, [dayFrac]);
  const [weather, setWeather] = useState<{ clouds?: number; haze?: number }>({});
  useEffect(() => {
    const authored = ["watch","tutorial"].includes(screen);
    sceneRef.current?.setCloudCoverage(authored ? undefined : weather.clouds);
    sceneRef.current?.setHaze(authored ? undefined : weather.haze);
  }, [weather, screen, doorReady]);
  const dayReader=useMemo(()=>workerChannel<DayRequest,ResearchDayFrame>(
    ()=>new Worker(new URL("./day.worker.ts",import.meta.url),{type:"module"})
  ),[state.sourceId]);
  useEffect(()=>()=>dayReader.dispose(),[dayReader]);
  const stateRef = useRef(state);
  stateRef.current = state;
  const runsRef = useRef(runs);
  runsRef.current = runs;
  const frameRef = useRef(frame);
  frameRef.current = frame;
  const loadErrorRef = useRef(loadError);
  loadErrorRef.current = loadError;
  const loadingRef = useRef(loading);
  loadingRef.current = loading;

  const loadSeqRef = useRef(0);

  const patchState = useCallback((patch: Partial<ObservatoryState>) => {
    setState((prev) => {
      const next = { ...prev, ...patch };
      if (patch.selectedSeat !== undefined && patch.selectedSeat !== prev.selectedSeat && patch.selectedPolicyId === undefined) {
        next.selectedPolicyId = null;
      }
      if (patch.selectedSeat !== undefined && patch.selectedSeat !== null) {
        if (patch.selectedCartId === undefined) next.selectedCartId = null;
        if (patch.selectedBuilding === undefined) next.selectedBuilding = null;
      }
      if (patch.selectedCartId !== undefined && patch.selectedCartId !== null) {
        if (patch.selectedSeat === undefined) {
          next.selectedSeat = null;
          next.selectedPolicyId = null;
        }
        if (patch.selectedBuilding === undefined) next.selectedBuilding = null;
      }
      if (patch.selectedBuilding !== undefined && patch.selectedBuilding !== null) {
        if (patch.selectedCartId === undefined) next.selectedCartId = null;
        if (patch.selectedSeat === undefined) {
          next.selectedSeat = null;
          next.selectedPolicyId = null;
        }
      }
      for (const k of Object.keys(next) as Array<keyof ObservatoryState>) {
        if (next[k] !== prev[k]) return next;
      }
      return prev;
    });
  }, []);

  const selectLens = useCallback((view: InfoView) => {
    setDockOpen(false);
    setRailMenu("none");
    setSeatDirectoryOpen(false);
    setLegendFilter((prev) => selectLensWithLegend(prev, view));
    const curSeat = stateRef.current.selectedSeat;
    if (view === "agents") {
      setEast((prev) => enterAgentsEastState(curSeat, prev));
      if (curSeat) setCharacterInitialTab("talk");
    } else {
      setEast((prev) => leaveAgentsEastState(curSeat, prev));
      if (curSeat) setCharacterInitialTab(view === "policies" ? "policies" : "trace");
    }
    if (view === "city") {
      const sc = sceneRef.current as (MountedObservatoryScene & {
        setFocusSeats?: (seats: ReadonlySet<string> | null, dim?: number) => void;
      }) | null;
      sc?.setFocusSeats?.(null);
      patchState({ view: "city", splitCompare: false, legendOpen: false, selectedBuilding: null, selectedCartId: null });
    } else if (view === "custom") {
      setCustomFilter((prev) => {
        // Opus R1 §2.3: first-time open applies meaningful `signal_nerves` preset
        const next =
          !prev.enabled && prev.presetId === null
            ? applyCustomFilterPreset("signal_nerves", prev)
            : { ...prev, enabled: true };
        const sig = customFilterToSignalFilter(next);
        const legacySigMode: ObservatoryState["signalFilter"] =
          sig.mode === "direct" || sig.mode === "market" ? sig.mode : "all";
        patchState({
          view: "custom",
          lens: "custom",
          legendOpen: true,
          selectedBuilding: null,
          selectedCartId: null,
          layers: customFilterToLayers(next),
          signalFilter: legacySigMode,
          signalChannels: sig.channelMap,
          customFilter: next,
          tradePathMode: next.layers.tradePathMode,
          tradeGood: next.layers.tradeGood,
          showAgentPawns: next.layers.streetLife.pawns,
          showTrafficInAnalysis: next.layers.streetLife.carts,
        });
        return next;
      });
    } else if (view === "policies") {
      // Sprint 3: Policy Lens auto-enables ME Dials in stageFlows
      const curFlows = stateRef.current.stageFlows ?? DEFAULT_STAGE_FLOW_CONFIG;
      patchState({
        view: "policies",
        lens: "policies",
        legendOpen: true,
        selectedBuilding: null,
        selectedCartId: null,
        stageFlows: { ...curFlows, mask: curFlows.mask | StageFlowFlag.ME_DIALS },
      });
    } else {
      patchState({ view, lens: view, legendOpen: true, selectedBuilding: null, selectedCartId: null });
    }
  }, [patchState]);

  const toggleSplitCompare = useCallback(() => {
    const nextSplit = !stateRef.current.splitCompare;
    if (nextSplit) {
      // §3.2 Matrix: Turning Curtain on closes west popovers & Study day and collapses East sheet to tab
      setDockOpen(false);
      setRailMenu("none");
      setSeatDirectoryOpen(false);
      setStudyOpen(false);
      setEast((prev) => (prev.mode ? { ...prev, collapsed: true } : prev));
      patchState({
        splitCompare: true,
        view: stateRef.current.view === "city" ? "trade" : stateRef.current.view,
      });
    } else {
      const sc = sceneRef.current as (MountedObservatoryScene & {
        setCurtainSplit?: (enabled: boolean, xRatio01: number, rightViewSpec?: InfoView) => void;
      }) | null;
      sc?.setCurtainSplit?.(false, 0.5);
      patchState({ splitCompare: false });
    }
  }, [patchState]);

  const closeLegendKeepingFilter = useCallback(() => {
    setLegendFilter((prev) => closeLegendKeepFilter(prev));
    patchState({ legendOpen: false });
  }, [patchState]);

  /** Observability readout: wipe the city against `rightView`, or drop the curtain when it already shows that lens. */
  const toggleObservabilityCurtain = useCallback((rightView: InfoView) => {
    if (stateRef.current.splitCompare && stateRef.current.view === rightView) {
      toggleSplitCompare();
      soundscape.playCurtainWipe("close");
      return;
    }
    selectLens(rightView);
    setStudyOpen(false);
    setEast((prev) => (prev.mode ? { ...prev, collapsed: true } : prev));
    const ratio = clampSplitRatio(stateRef.current.splitRatio ?? 0.5);
    sceneRef.current?.setCurtainSplit(true, ratio, rightView);
    patchState({ splitCompare: true, splitRatio: ratio, view: rightView });
    // On a phone the open tray would cover the comparison.
    if (window.innerWidth < 900) closeLegendKeepingFilter();
    soundscape.playCurtainWipe("right");
  }, [closeLegendKeepingFilter, patchState, selectLens, toggleSplitCompare]);

  const toggleFilterEnabled = useCallback((enabled: boolean) => {
    setLegendFilter((prev) => {
      const next = setFilterEnabled(prev, enabled);
      const renderedView = next.filterEnabled ? next.activeView : "city";
      if (!next.filterEnabled) {
        const sc = sceneRef.current as (MountedObservatoryScene & {
          setFocusSeats?: (seats: ReadonlySet<string> | null, dim?: number) => void;
        }) | null;
        sc?.setFocusSeats?.(null);
      }
      patchState({ view: renderedView, lens: next.lastNonCityView });
      return next;
    });
  }, [patchState]);

  const applyCustomFilterConfig = useCallback((nextCfg: CustomFilterConfig) => {
    setCustomFilter(nextCfg);
    const sig = customFilterToSignalFilter(nextCfg);
    const legacySigMode: ObservatoryState["signalFilter"] =
      sig.mode === "direct" || sig.mode === "market" ? sig.mode : "all";
    const sc = sceneRef.current as (MountedObservatoryScene & {
      setFocusSeats?: (seats: ReadonlySet<string> | null, dim?: number) => void;
    }) | null;
    if (nextCfg.enabled && nextCfg.selectedSeats.length > 0) {
      sc?.setFocusSeats?.(new Set(nextCfg.selectedSeats), Math.max(0.1, 1 - nextCfg.dimBackground));
    } else {
      sc?.setFocusSeats?.(null);
    }
    const patch: Partial<ObservatoryState> = {
      view: nextCfg.enabled ? "custom" : "city",
      lens: nextCfg.enabled ? "custom" : stateRef.current.lens,
      layers: customFilterToLayers(nextCfg),
      signalFilter: legacySigMode,
      signalChannels: sig.channelMap,
      customFilter: nextCfg,
      tradePathMode: nextCfg.layers.tradePathMode,
      tradeGood: nextCfg.layers.tradeGood,
      showAgentPawns: nextCfg.layers.streetLife.pawns,
      showTrafficInAnalysis: nextCfg.layers.streetLife.carts,
    };
    if (nextCfg.selectedSeats.length === 1) {
      patch.selectedSeat = nextCfg.selectedSeats[0]!;
    } else if (nextCfg.selectedSeats.length === 0 && stateRef.current.view === "custom") {
      patch.selectedSeat = null;
    }
    setLegendFilter((prev) => ({
      ...prev,
      activeView: nextCfg.enabled ? "custom" : prev.activeView,
      filterEnabled: nextCfg.enabled,
      lastNonCityView: nextCfg.enabled ? "custom" : prev.lastNonCityView,
    }));
    patchState(patch);
  }, [patchState]);

  // Trigger lazy catalog load whenever user opens Archive / Studio / Hub / leaves Explore (never on guided Research!).
  useEffect(() => {
    if (catalogRequested) return;
    if (archiveOpen || runStudioOpen || liveDockOpen || screen !== "explore" || explorerMode === "hub") {
      setCatalogRequested(true);
    }
  }, [catalogRequested, archiveOpen, runStudioOpen, liveDockOpen, screen, explorerMode]);

  // Load available real runs + Synthetic N=100 / N=37 benchmarks (persistent catalogError stays independent of direct-run frame loads!)
  useEffect(() => {
    if (!catalogRequested) return;
    let alive = true;
    const initialFast = resolveFastEntry(location.search);
    if (!initialFast) arrivalTrack("catalog", 0.35, "Charting recorded worlds");
    listAvailableRuns()
      .then((list) => {
        if (!alive) return;
        setRuns(list);
        setCatalogError(null);
        const current = roomRef.current;
        if (current === "research" || (stateRef.current.sourceId !== "auto" && current === "tutorial")) return;
        // Never interrupt or overwrite a city already booted via EntryPacketV1 or chosen by the visitor!
        if (initialFast && stateRef.current.sourceId !== "auto") {
          const targetMeta = list.find((r) => r.id === stateRef.current.sourceId);
          const targetLabel = targetMeta?.name ?? stateRef.current.sourceId.replace(/^runs\//, "").replace(/\/export$/, "");
          arrivalTrack("catalog", 1, targetLabel);
          return;
        }
        let resolved = resolveInitialSource(list, stateRef.current.sourceId);
        const hero = heroRun(list, current === "watch" ? story : DEFAULT_EPISODE);
        const featured = ["watch","tutorial","swarm"].includes(current);
        if (featured && !(current === "swarm" && stateRef.current.sourceId !== "auto")) {
          resolved = {sourceId:hero?.id ?? DEFAULT_EPISODE.runId,defaultDay:current === "watch" || current === "tutorial" ? 1 : story.day};
        }
        const targetMeta = list.find((r) => r.id === resolved.sourceId);
        const targetLabel = targetMeta?.name ?? resolved.sourceId.replace(/^runs\//, "").replace(/\/export$/, "");
        arrivalTrack("catalog", 1, targetLabel);
        const searchHasDay = !featured && new URLSearchParams(location.search).has("day");
        if (resolved.corpusOnlyRunName) {
          setLoadError(null);
          setAfterlifeDay(null);
          setCorpusNotice(
            `Recorded 3D replay requires local runs/${resolved.corpusOnlyRunName}/ · showing benchmark metrics from tracked corpus`,
          );
        }
        setState((prev) => ({
          ...prev,
          sourceId: resolved.sourceId,
          day: current === "tutorial" || searchHasDay && !resolved.corpusOnlyRunName ? prev.day : resolved.defaultDay,
        }));
      })
      .catch((err) => {
        if (!alive) return;
        const msg = err instanceof Error ? err.message : String(err);
        setCatalogError(`Could not load simulation catalog: ${msg}`);
        if (stateRef.current.sourceId === "auto") {
          setError(`Could not list runs: ${msg}`);
        }
      })
      .finally(() => {
        if (alive) setCatalogSettled(true);
      });
    return () => { alive = false; };
  }, [catalogRetryNonce, catalogRequested]);

  // Load current day's real ResearchDayFrame whenever sourceId, day, or retryNonce changes (ZERO silent synthetic swap!)
  // Monotonic `loadSeqRef` + exact `(requestedSource, requestedDay)` check prevents Preact's async effect-cleanup microtask
  // from EVER reverting `state.day` back to a stale day (which caused infinite 4<->5 / 99<->100 scrub ping-pong freezes!).
  const citiesCatalogReady = catalogSettled || !state.sourceId.startsWith("cities/");

  useEffect(() => {
    // Do NOT fetch a city or mount an invisible WebGL canvas while Hub or Research Explorer owns the viewport!
    if (screen === "explore" && explorerMode !== "world") return;
    const requestedSource = state.sourceId;
    const requestedDay = state.day;
    if (!requestedSource || requestedSource === "auto") return;
    // Wait for listAvailableRuns() before fetching a community city without an explicit ?day= param;
    // otherwise openCommunityBundle()'s shared promise gets aborted when resolved.defaultDay updates day 12 -> 100!
    if (
      !citiesCatalogReady &&
      requestedSource.startsWith("cities/") &&
      !new URLSearchParams(location.search).has("day")
    ) {
      return;
    }
    let alive = true;
    const reqSeq = ++loadSeqRef.current;
    const ac = new AbortController();
    setLoading(true);
    setLoadError(null);
    (sceneRef.current as (MountedObservatoryScene & { setDayLoadInFlight?: (loading: boolean) => void }) | null)?.setDayLoadInFlight?.(true);
    const changingRun = frameRef.current?.sourceId !== requestedSource;
    const isColdBoot = !sceneRef.current || isArriving();
    if (!isColdBoot && inCity(roomRef.current) && !stateRef.current.playing && !isScrubbingRef.current) beginRunSwitch();
    const runMeta = runsRef.current.find((r) => r.id === requestedSource || r.name === requestedSource);
    const runLabel = runMeta?.name ?? requestedSource.replace(/^runs\//, "").replace(/\/export$/, "");
    const fmtBytes = (n: number) => (n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
    if (changingRun && isColdBoot && !scoresOpen && !archiveOpen && !error) {

      arrivalTrack("catalog", 1, runLabel);
      arrivalTrack("data", 0.05, runLabel);
    }
    const onLoadProgress = changingRun && isColdBoot
      ? (ev: { phase: "download" | "decompress" | "hydrate"; loadedBytes: number; totalBytes: number | null; fraction: number }) => {
          if (!alive || ac.signal.aborted) return;
          if (ev.phase === "download") {
            const detail =
              ev.totalBytes && ev.totalBytes > 0
                ? `${runLabel} · ${fmtBytes(ev.loadedBytes)} / ${fmtBytes(ev.totalBytes)}`
                : ev.loadedBytes > 0
                  ? `${runLabel} · ${fmtBytes(ev.loadedBytes)}`
                  : runLabel;
            const frac = Number.isFinite(ev.fraction) ? Math.max(0, Math.min(1, ev.fraction)) : 0;
            arrivalTrack("data", 0.05 + frac * 0.70, detail);
          } else if (ev.phase === "decompress") {
            arrivalTrack("data", 0.85, runLabel);
          } else if (ev.phase === "hydrate") {
            arrivalTrack("data", 0.94, runLabel);
          }
        }
      : undefined;
    // Cold Dawn #1: start loading & mounting the 3D scene module IMMEDIATELY in parallel
    // with loadResearchDay() as soon as a valid 3D source resolves (never serialize behind day decode!).
    setSceneRequested(true);
    // The playback scheduler owns lookahead while running. At 8× the
    // adjacent day may be very large and is never part of this stride.
    loadPlatformDay(runMeta, requestedSource, requestedDay, ac.signal, !stateRef.current.playing && !outsideExplore, onLoadProgress)
      .then(async (f) => {
        if(alive && !ac.signal.aborted && stateRef.current.playing && !changingRun)
          await sceneRef.current?.prepareFrame(f);
        if (changingRun && isColdBoot && alive && !ac.signal.aborted) {
          arrivalTrack("data", 1, runLabel);
          arrivalTrack(
            "city",
            0.15,
            `Day ${f.day} · ${f.agentCount} agents · ${f.totalBuildings.toLocaleString()} buildings`,
          );
          // Let the caption and rising sun paint before the synchronous WebGL/geometry build.
          if (!document.hidden) await new Promise<void>(resolve => setTimeout(resolve, 0));
        }
        if (
          !alive ||
          ac.signal.aborted ||
          reqSeq !== loadSeqRef.current ||
          stateRef.current.sourceId !== requestedSource ||
          stateRef.current.day !== requestedDay
        ) {
          return;
        }
        // Push frame to WebGL scene FIRST so GPU present starts immediately before Preact HUD reconciliation (G-P6!)
        // §6.2 Scrub coalescing: while dragging, issue at most one `preview` setFrame per animation frame (latest wins).
        const scEx = sceneRef.current as (MountedObservatoryScene & {
          setDayLoadInFlight?: (loading: boolean) => void;
          setFrame: (frame: ResearchDayFrame, opts?: { mode?: "preview" | "commit" }) => void;
        }) | null;
        scEx?.setDayLoadInFlight?.(false);
        if (isScrubbingRef.current) {
          pendingPreviewFrameRef.current = f;
          if (previewRafRef.current == null) {
            previewRafRef.current = requestAnimationFrame(() => {
              previewRafRef.current = null;
              const latest = pendingPreviewFrameRef.current;
              pendingPreviewFrameRef.current = null;
              if (!latest) return;
              const curSc = sceneRef.current as (MountedObservatoryScene & {
                setFrame: (frame: ResearchDayFrame, opts?: { mode?: "preview" | "commit" }) => void;
              }) | null;
              curSc?.setFrame(latest, { mode: isScrubbingRef.current ? "preview" : "commit" });
            });
          }
        } else {
          if (previewRafRef.current != null) {
            cancelAnimationFrame(previewRafRef.current);
            previewRafRef.current = null;
          }
          pendingPreviewFrameRef.current = null;
          scEx?.setFrame(f, { mode: "commit" });
          if (changingRun && isColdBoot && scEx) {
            arrivalTrack(
              "city",
              1,
              `Day ${f.day} · ${f.agentCount} agents · ${f.totalBuildings.toLocaleString()} buildings`,
            );
          }
        }
        setFrame(f);
        setSceneRequested(true);
        setLoading(false);
        if (sceneRef.current) setError(null);
        setLoadError(null);
        // Pause autoplay cleanly when events HTTP failed so Day 100 Act I stays locked showing POLICY RUNS (TODAY) = "…" + Retry!
        if (f.eventsUnavailable) {
          setState((prev) =>
            prev.day === f.day && !prev.playing
              ? prev
              : { ...prev, day: f.day, playing: false },
          );
        } else if (f.day !== requestedDay) {
          // Only update state.day if the loader genuinely clamped an out-of-range requestedDay (NEVER bounce against a newer scrub!)
          setState((prev) => (prev.day === requestedDay && prev.day !== f.day ? { ...prev, day: f.day } : prev));
        }
      })
      .catch((err) => {
        const isAbortErr = Boolean(
          err && typeof err === "object" && "name" in err && (err as { name?: string }).name === "AbortError",
        );
        if (
          !alive ||
          ac.signal.aborted ||
          reqSeq !== loadSeqRef.current ||
          stateRef.current.sourceId !== requestedSource ||
          stateRef.current.day !== requestedDay
        ) {
          return;
        }
        // If a shared cached bundle promise was aborted by a prior effect cleanup while OUR signal is still active,
        // retry once after microtask cleanup instead of silently hanging at 20%!
        if (isAbortErr) {
          window.setTimeout(() => {
            if (alive && !ac.signal.aborted && reqSeq === loadSeqRef.current) {
              setRetryNonce((n) => n + 1);
            }
          }, 30);
          return;
        }
        setLoading(false);
        (sceneRef.current as (MountedObservatoryScene & { setDayLoadInFlight?: (loading: boolean) => void }) | null)?.setDayLoadInFlight?.(false);
        if (roomRef.current !== "research") setFrame(null);
        setState((prev) => (prev.playing ? { ...prev, playing: false } : prev));
        if (err instanceof RunLoadError) {
          setLoadError({ runId: err.runId, day: err.day, message: err.message });
        } else {
          setLoadError({
            runId: requestedSource,
            day: requestedDay,
            message: err instanceof Error ? err.message : String(err),
          });
        }
      });
    return () => {
      alive = false;
      ac.abort();
    };
  }, [state.sourceId, state.day, retryNonce, citiesCatalogReady, screen, explorerMode]);

  // Research dialogs suspend rendering and errors can preclude a frame.
  useEffect(() => {
    if (error || loadError || scoresOpen || archiveOpen) finishArrival();
  }, [error, loadError, scoresOpen, archiveOpen]);

  useEffect(() => {
    const sc = sceneRef.current as (MountedObservatoryScene & {
      setStageMode?: (mode: "city" | "agents" | "policies") => void;
      setStageFlows?: (flows: StageFlowConfig) => void;
      setHighlightedMessageId?: (id: string | null) => void;
    }) | null;
    if (!sc) return;
    const isDirectStageView =
      state.view === "city" || state.view === "agents" || state.view === "policies";
    const flows = state.stageFlows ?? DEFAULT_STAGE_FLOW_CONFIG;
    const rafId = requestAnimationFrame(() => {
      if (isDirectStageView) {
        sc.setStageMode?.(state.view as "city" | "agents" | "policies");
      }
      sc.setStageFlows?.(flows);
    });
    return () => cancelAnimationFrame(rafId);
  }, [sceneRequested, state.view, state.stageFlows]);

  useEffect(() => {
    const sc = sceneRef.current as (MountedObservatoryScene & {
      setHighlightedMessageId?: (id: string | null) => void;
    }) | null;
    sc?.setHighlightedMessageId?.(highlightedMessageId ?? selectedMessageId);
  }, [highlightedMessageId, selectedMessageId]);

  useEffect(() => {
    const sc = sceneRef.current as (MountedObservatoryScene & {
      setHighlightedPolicyId?: (id: string | null) => void;
      setPolicyFocus?: (seat: string | null, policyId: string | null) => void;
    }) | null;
    sc?.setHighlightedPolicyId?.(hoveredPolicyId ?? state.selectedPolicyId);
    sc?.setPolicyFocus?.(state.selectedSeat, state.selectedPolicyId);
  }, [hoveredPolicyId, state.selectedSeat, state.selectedPolicyId]);

  // Mount 3D WebGL scene asynchronously via dynamic import("./scene") (Opus R1 B1: removes scene + three from main.js!)
  useEffect(() => {
    if (!sceneRequested) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    let handle: MountedObservatoryScene | null = null;
    let cancelled = false;
    let frameKickRaf = 0;

    void import("./scene")
      .then(({ mountObservatoryScene }) => {
        if (typeof performance !== "undefined" && typeof performance.mark === "function") {
          try {
            performance.mark("eridu:sceneChunkLoaded");
          } catch {
            /* ignore */
          }
        }
        if (cancelled) return;
        arrivalTrack("scene", 0.15, "module ready");
        const sceneCallbacks: ObservatoryCallbacks & {
          onSelectBuilding?: (b: SelectedBuilding | null) => void;
          onBubbles?: (nextBubbles: SpeechBubbleAnchor[]) => void;
        } = {
          onScoreHover: setHoverScore,
          onPresented: (f) => {
            if (f.sourceId === stateRef.current.sourceId && f.day === stateRef.current.day) {
              setPresented(f);
              arrivalTrack("firstFrame", 1);
              finishArrival();
              const pendingPose = pendingBranchPoseRef.current;
              if (pendingPose && pendingPose.sourceId === f.sourceId && pendingPose.pose.length >= 6) {
                pendingBranchPoseRef.current = null;
                const p = pendingPose.pose;
                sceneRef.current?.setCameraPose([p[0]!, p[1]!, p[2]!], [p[3]!, p[4]!, p[5]!]);
                if (branchVeilTimerRef.current != null) window.clearTimeout(branchVeilTimerRef.current);
                branchVeilTimerRef.current = window.setTimeout(() => {
                  setBranchVeilUrl(null);
                  branchVeilTimerRef.current = null;
                }, 140);
              }
            }
          },
          onTelemetry: (t) => {
            if (typeof t.fps === "number" && Number.isFinite(t.fps)) {
              liveFpsRef.current = t.fps;
            }
            const scWithStats = sceneRef.current as (MountedObservatoryScene & {
              getLensStats?: () => LensStats | null;
            }) | null;
            const nextStats = scWithStats?.getLensStats?.() ?? t.lensStats ?? null;
            if (nextStats) {
              setLensStats((prev) => {
                if (
                  prev &&
                  prev.lens === nextStats.lens &&
                  prev.shown === nextStats.shown &&
                  prev.total === nextStats.total &&
                  prev.byChannel?.direct.total === nextStats.byChannel?.direct.total &&
                  prev.byChannel?.orders.total === nextStats.byChannel?.orders.total &&
                  prev.byChannel?.market.total === nextStats.byChannel?.market.total &&
                  prev.byChannel?.trader.total === nextStats.byChannel?.trader.total
                ) {
                  return prev;
                }
                return nextStats;
              });
            }
            const nextScoreScale =
              t.scoreScale ??
              (sceneRef.current as (MountedObservatoryScene & { getScoreScale?: () => ScoreScaleInfo }) | null)?.getScoreScale?.();
            if (nextScoreScale) {
              setScoreScale((prev) =>
                prev && prev.agentTick === nextScoreScale.agentTick && prev.totalTick === nextScoreScale.totalTick
                  ? prev
                  : nextScoreScale,
              );
            }
            setTelemetry((prev) => {
              if (
                prev &&
                prev.detectedZoom === t.detectedZoom &&
                prev.instances === t.instances &&
                prev.activeCarts === t.activeCarts &&
                prev.giftRiderCount === t.giftRiderCount &&
                prev.signalsEdgesTotal === t.signalsEdgesTotal &&
                prev.signalsEdgesDrawn === t.signalsEdgesDrawn &&
                prev.agentCount === t.agentCount &&
                prev.atlasesLoaded === t.atlasesLoaded
              ) {
                return prev;
              }
              return t;
            });
          },
          onLabels: (nextLabels) => {
            const store = overlayStoreRef.current;
            if (!store) return;
            store.labels = nextLabels;
            notifyProjectedOverlayStore(store);
          },
          onBubbles: (nextBubbles) => {
            const store = overlayStoreRef.current;
            if (!store) return;
            store.bubbles = nextBubbles;
            notifyProjectedOverlayStore(store);
          },
          onOverlayArcCallout: (nextCallout) => {
            const store = overlayStoreRef.current;
            if (!store) return;
            store.arcCallout = nextCallout;
            notifyProjectedOverlayStore(store);
          },
          onSelectSeat: (seat) => {
            if (seat) {
              const v = stateRef.current.view;
              setCharacterInitialTab(v === "policies" ? "policies" : v === "agents" ? "talk" : "trace");
              setStudyOpen(false);
              setEast((prev) => selectAgentEastState(prev));
              if (typeof window !== "undefined" && window.innerWidth < 900) {
                setDockOpen(false);
                setRailMenu("none");
                setSeatDirectoryOpen(false);
              }
            } else {
              setEast(stateRef.current.view === "agents" ? { mode: "all", collapsed: true } : { mode: null, collapsed: false });
            }
            setLivingEntity(null);
            patchState({ selectedSeat: seat, selectedCartId: null, selectedBuilding: null });
          },
          onCurtainPresented: ((splitCssPx: number, ratio01: number) => {
            curtainOverlayRef.current?.setLivePx(splitCssPx, ratio01);
          }) as CurtainPresentedCallback,
          onSelectLiving: (e) => { setLivingEntity(e); },
          onSelectShipment: (tripId, entity) => {
            setLivingEntity(entity);
            if (tripId) {
              patchState({ selectedCartId: tripId, selectedSeat: null, selectedPolicyId: null, selectedBuilding: null });
            } else if (entity) {
              patchState({ selectedCartId: null, selectedSeat: null, selectedPolicyId: null, selectedBuilding: null });
            }
          },
          onOpenPolicies: (seat) => { setCharacterInitialTab("policies"); setStudyOpen(false); setEast(prev => selectAgentEastState(prev)); patchState({ view: "policies", selectedSeat: seat, selectedCartId: null, selectedBuilding: null }); },
          onVessel: v => {
            setVessel(v);
            if (v) {
              setStudyOpen(false); setCameraMenu(false);
              patchState({ playing: false, selectedSeat: null, selectedPolicyId: null, selectedBuilding: null, selectedCartId: null });
            }
          },
          onSelectCart: (cartId) => patchState({ selectedCartId: cartId, selectedSeat: null, selectedPolicyId: null, selectedBuilding: null }),
          onSelectBuilding: (building) => { setLivingEntity(null); patchState({ selectedBuilding: building, selectedCartId: null, selectedSeat: null, selectedPolicyId: null }); },
          onStatePatch: (patch) => {
            if (curtainDraggingRef.current) return;
            patchState(patch);
          },
          onBootProgress: (fraction, title, detail) => {
            const normTitle = (title ?? "").trim().toLowerCase();
            const normDetail = (detail ?? "").trim().toLowerCase();
            if (
              normTitle === "catalog" ||
              normTitle === "data" ||
              normTitle === "scene" ||
              normTitle === "city" ||
              normTitle === "shaders" ||
              normTitle === "firstframe"
            ) {
              const track = (normTitle === "firstframe" ? "firstFrame" : normTitle) as ArrivalTrack;
              arrivalTrack(track, fraction, detail);
              return;
            }
            if (normDetail.includes("shader")) {
              const shaderLocal = normDetail.includes("ready")
                ? 1
                : fraction <= 1 && fraction > 0.64
                  ? Math.max(0, Math.min(1, (fraction - 0.64) / 0.28))
                  : fraction;
              arrivalTrack("shaders", shaderLocal, detail);
              return;
            }
            const sceneLocal = fraction <= 0.45
              ? Math.max(0, Math.min(1, (fraction - 0.2) / 0.25))
              : Math.max(0, Math.min(1, fraction));
            arrivalTrack("scene", sceneLocal, detail);
          },
          onAutoCameraChange: (enabled) => {
            autoCameraRef.current = enabled;
            setAutoCamera(enabled);
            if (!enabled) {
              setActiveAutoChronicleId(null);
            }
            if (!enabled && directorStateRef.current.mode === "director") {
              const res = stepDirector(directorStateRef.current, { type: "set_mode", mode: "free", followSeat: null }, Date.now());
              directorStateRef.current = res.state;
              setDirectorMode("free");
              setDirectorYieldSec(0);
            }
          },
          onAutoCameraOrbitComplete: () => {
            advanceAutoChronicleRef.current();
          },
          getRuns: () => runsRef.current,
        };
        handle = mountObservatoryScene(canvas, stateRef.current, sceneCallbacks);
        sceneRef.current = handle;
        Object.assign(window, {__ERIDU_SCENE__:handle});
        arrivalTrack("scene", 1);
        const mountedRun = runsRef.current.find((r) => r.id === stateRef.current.sourceId);
        const mountedScale = mountedRun?.finalScore ?? frameRef.current?.score ?? 0;
        if (mountedScale > 0) handle.setRunScaleScore(mountedScale);
        const kickInitialFrame = () => {
          if (cancelled || !handle || !frameRef.current) return;
          const f = frameRef.current;
          const summary = `Day ${f.day} · ${f.agentCount} agents · ${f.totalBuildings.toLocaleString()} buildings`;
          handle.setFrame(f);
          arrivalTrack("city", 1, summary);
          void (handle as MountedObservatoryScene & { precompileViews?: () => Promise<void> }).precompileViews?.();
        };
        if (frameRef.current) {
          const f = frameRef.current;
          arrivalTrack(
            "city",
            0.5,
            `Day ${f.day} · ${f.agentCount} agents · ${f.totalBuildings.toLocaleString()} buildings`,
          );
          if (document.hidden) {
            kickInitialFrame();
          } else {
            frameKickRaf = window.requestAnimationFrame(kickInitialFrame);
          }
        }

        const api = window.__ERIDU_PROTO__;
        if (api) {
          const origSetState = api.setState.bind(api);
          api.setState = (patch: Partial<ObservatoryState>) => {
            if (patch.day !== undefined && patch.day <= (frameRef.current?.totalDays ?? 100)) {
              setAfterlifeDay(null);
            }
            origSetState(patch);
            patchState(patch);
          };
          const origSetStyle = api.setArchitecturalStyle?.bind(api);
          api.setArchitecturalStyle = (style: ArchitecturalStyleId) => {
            origSetStyle?.(style);
            patchState({ architecturalStyle: style, crossStyleStack: null });
          };
          const origSetStack = api.setCrossStyleStack?.bind(api);
          api.setCrossStyleStack = (stack: CrossStyleStack | null) => {
            origSetStack?.(stack);
            patchState({ crossStyleStack: stack });
          };
          const origSetRoad = api.setRoadAppearance?.bind(api);
          api.setRoadAppearance = (road: RoadAppearanceId) => {
            origSetRoad?.(road);
            patchState({ roadAppearance: road });
          };
          const origSetLvl = api.setLevelPreviewOverride?.bind(api);
          api.setLevelPreviewOverride = (level: number | null) => {
            origSetLvl?.(level);
            patchState({ levelPreviewOverride: level });
          };
        }
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("[ERIDU WebGL init error]", err);
        (window as unknown as { __ERIDU_WEBGL_ERR__?: string }).__ERIDU_WEBGL_ERR__ =
          err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err);
        setError(`WebGL Observatory could not start: ${err instanceof Error ? err.message : String(err)}`);
      });

    return () => {
      cancelled = true;
      if (frameKickRaf) window.cancelAnimationFrame(frameKickRaf);
      handle?.dispose();
      Reflect.deleteProperty(window,"__ERIDU_SCENE__");
      sceneRef.current = null;
    };
  }, [patchState, sceneRequested]);

  // Lazy-install deterministic window.__ERIDU_CINEMA__ v1 runtime API (0 bytes of cinema-api/storyboard on normal interactive boot!)
  useEffect(() => {
    if (typeof window === "undefined") return;
    let disposed = false;
    let realApi: EriduCinemaApi | null = null;
    let loadPromise: Promise<EriduCinemaApi> | null = null;

    const buildBridge = (): CinemaRuntimeBridge => ({
      getScene: () => sceneRef.current as ReturnType<CinemaRuntimeBridge["getScene"]>,
      getState: () => stateRef.current,
      getFrame: () => frameRef.current,
      getAfterlifeLastDay: () => {
        const curRun = runsRef.current.find((r) => r.id === stateRef.current.sourceId);
        return afterlifeSeriesRef.current?.lastDay ?? curRun?.afterlifeLastDay ?? null;
      },
      getAtlasesLoaded: () => Boolean(telemetryRef.current?.atlasesLoaded),
      getChronicleBeats: () => chronicleLogRef.current,
      patchState,
      setTheme: (nextTheme) => setTheme(nextTheme),
      setAfterlifeDay: (d) => setAfterlifeDay(d),
      setCinemaMode: (active) => {
        setCinemaRenderActive(active);
        if (active) setScreen("explore");
      },
      setCinemaTitleCards: (cards) => setCinemaTitleCards(cards),
      setCinemaBrandOverlay: (brand) => setCinemaBrandOverlay(brand),
      setCinemaCurtainHairline: (hairline) => setCinemaCurtainHairline(hairline),
      setLastThoughtOverlay: (st) => setLastThoughtState(st),
      applyCustomFilter: applyCustomFilterConfig,
      loadDayFrame: (sourceId, day) => loadResearchDay(sourceId, day),
      warmDayFrame: (sourceId, day) => {
        void loadResearchDay(sourceId, day).catch(() => {});
      },
      switchRunId: async (runId) => {
        const needle = runId.trim().toLowerCase();
        const match = runsRef.current.find(
          (r) =>
            r.id.toLowerCase() === needle ||
            r.name.toLowerCase() === needle ||
            (r.communitySlug ?? "").toLowerCase() === needle,
        );
        const nextSource = match?.id ?? (runId.includes("/") ? runId : `runs/${runId}/export`);
        patchState({ sourceId: nextSource, day: 1, playing: false });
        const loaded = await loadResearchDay(nextSource, 1);
        frameRef.current = loaded;
        setFrame(loaded);
        sceneRef.current?.setFrame(loaded);
      },
      commitLoadedFrame: (loaded) => {
        frameRef.current = loaded;
        setFrame(loaded);
      },
    });

    const ensureCinemaApi = (): Promise<EriduCinemaApi> => {
      if (realApi) return Promise.resolve(realApi);
      if (!loadPromise) {
        loadPromise = Promise.all([
          import("./cinema-api"),
          CinemaBrandOverlay.preload().catch(() => null),
        ]).then(([{ createCinemaApi }]) => {
          const api = createCinemaApi(buildBridge());
          if (!disposed) {
            realApi = api;
            window.__ERIDU_CINEMA__ = api;
          }
          return api;
        });
      }
      return loadPromise;
    };

    const proxyApi = {
      version: 1 as const,
      ready: async () => (await ensureCinemaApi()).ready(),
      load: async (sb: unknown, opts?: Parameters<EriduCinemaApi["load"]>[1]) => (await ensureCinemaApi()).load(sb, opts),
      renderFrameAt: async (tSec: number) => (await ensureCinemaApi()).renderFrameAt(tSec),
      isFrameReady: () => {
        if (realApi) return realApi.isFrameReady();
        const sc = sceneRef.current as (MountedObservatoryScene & { isFrameReady?: () => boolean }) | null;
        return Boolean(sc && frameRef.current && (sc.isFrameReady ? sc.isFrameReady() : telemetryRef.current?.atlasesLoaded));
      },
      advanceFixedStep: (dtSec: number) => {
        if (realApi) return realApi.advanceFixedStep(dtSec);
        const sc = sceneRef.current as (MountedObservatoryScene & { advanceFixedStep?: (dt: number) => ReturnType<EriduCinemaApi["advanceFixedStep"]> }) | null;
        return sc?.advanceFixedStep?.(dtSec) ?? { renderCount: 0, timeSec: 0, drawCalls: 0, triangles: 0, frameReady: false };
      },
      getRunStoryBeats: () => [...chronicleLogRef.current],
      unload: () => { realApi?.unload(); },
    } as unknown as EriduCinemaApi;

    window.__ERIDU_CINEMA__ = proxyApi;
    if (cinemaRenderActive) {
      void ensureCinemaApi();
    }
    return () => {
      disposed = true;
      if (window.__ERIDU_CINEMA__ === proxyApi || window.__ERIDU_CINEMA__ === realApi) {
        delete window.__ERIDU_CINEMA__;
      }
    };
  }, [patchState, applyCustomFilterConfig, cinemaRenderActive]);

  // Push ObservatoryState changes to 3D scene
  useEffect(() => {
    sceneRef.current?.updateState(state);
  }, [state]);

  // Pause 3D WebGL render loop while any full-screen modal (Economy, Archive, Findings) is open,
  // or once the scene has presented behind the opaque homepage.
  useEffect(() => {
    const sc = sceneRef.current;
    sc?.setPausedRender?.(scoresOpen || archiveOpen);
    return () => sc?.setPausedRender?.(false);
  }, [screen, sceneRequested, doorReady, !!presented, scoresOpen, archiveOpen]);

  // Sync canonical shareable URL deep-link (?run=&era=&day=&lens=&panel=&agent=&zoom=&split=)
  const activePanel: ObservatoryPanel = scoresOpen
      ? "economy"
      : archiveOpen
        ? "archive"
        : "none";

  const effectiveAfterlifeDay = useMemo(() => {
    if (afterlifeDay == null) return null;
    if (screen === "tutorial" || screen === "research") return afterlifeDay;
    const total = Math.max(1, frame?.totalDays ?? 100);
    const maxA = afterlifeSeries?.lastDay ?? runs.find((r) => r.id === state.sourceId)?.afterlifeLastDay ?? null;
    if (maxA != null && maxA <= total) return null;
    if (maxA != null && afterlifeDay > maxA) return maxA;
    return afterlifeDay;
  }, [afterlifeDay, afterlifeSeries?.lastDay, runs, state.sourceId, frame?.totalDays, screen]);

  // Clamp out-of-range ?era=machine&day=250 URLs strictly to actual series bounds BEFORE rewriting URL!
  // On status === "error", keep afterlifeDay intact so Retry restores the exact requested day cleanly!
  useEffect(() => {
    if (afterlifeDay == null || roomRef.current === "tutorial" || roomRef.current === "research") return;
    if (afterlifeLoad.status === "error" || afterlifeLoad.status === "loading") return;
    const total = Math.max(1, frame?.totalDays ?? 100);
    const runMatch = runs.find((r) => r.id === state.sourceId);
    if (afterlifeLoad.status === "missing") {
      setAfterlifeDay(null);
      setClampedNotice("No post-agent continuation recorded");
      return;
    }
    const maxA = afterlifeSeries?.lastDay ?? runMatch?.afterlifeLastDay ?? null;
    if (maxA == null) return;
    if (maxA <= total) {
      setAfterlifeDay(null);
      setClampedNotice("No post-agent continuation recorded");
      return;
    }
    if (afterlifeDay > maxA) {
      setAfterlifeDay(maxA);
      const isVerifiedStall = afterlifeSeries
        ? afterlifeSeries.stallVerified === true
        : runMatch?.afterlifeStallVerified === true;
      const isIncomplete = afterlifeSeries
        ? (!afterlifeSeries.stallVerified && (afterlifeSeries.regime === "incomplete" || afterlifeSeries.lastDay < afterlifeSeries.targetDay))
        : (!isVerifiedStall && (runMatch?.afterlifeRegime === "incomplete" || runMatch?.afterlifeRegime === "stalled"));
      setClampedNotice(
        isVerifiedStall
          ? `Clamped to Day ${maxA} · run stalled`
          : isIncomplete
            ? `Incomplete · Last recorded D${maxA}`
            : `Clamped to Day ${maxA} · final recorded day`,
      );
    }
  }, [afterlifeDay, afterlifeLoad.status, afterlifeSeries, runs, state.sourceId, frame?.totalDays]);

  const featuredRun = heroRun(runs,story);
  const episode = useEpisodeRoom({ story, screen, frame, scene: sceneRef, canvas: canvasRef, sharing: shareOpen,
    ready: doorReady && !!sceneRef.current && frame?.runName === story.runId && !cinemaRenderActive,
    sparse: isCorpusOnlyRun(featuredRun), patch: patchState, machineDay: setAfterlifeDay,
    explore: (target, manual) => {
      navigate("explore");
      setModeClean("free");
      const view = target.curtain?.right ?? target.lens;
      const seat = manual ? null : seatInFrame(frame, target.seat ?? (target.panel === "board" ? "Agent-1" : null));
      selectLens(view);
      closeLegendKeepingFilter();
      setAfterlifeDay(target.era === "act2" ? target.day : null);
      patchState({ day: Math.min(story.day, target.day), playing: false, selectedSeat: seat,
        selectedPolicyId: null, splitCompare: !!target.curtain, splitRatio: target.curtain?.ratio ?? 0.5,
        cartFilter: target.filter === "policy" ? "policy" : "all" });
      if (seat) {
        setCharacterInitialTab(target.panel === "activity" ? "actions" : target.panel === "board" ? "board" : "policies");
        setFocusMessageId(target.panel === "board" ? "board:" + seat : null);
        setEast({ mode: "agent", collapsed: false });
      }
      if (target.compareRunId) {
        setSelectedRivalId(runs.find(r => r.name === target.compareRunId)?.id ?? null);
        setProductionOpen(true);
      }
    },
  });
  const beat = reelCaption?.id ?? (storyActive ? STORY_BEAT_IDS[storyBeatIdx] : chronicleVisible[0]?.beat.id);
  const currentCanonicalUrl = useMemo(() => {
    if (screen === "studio") return location.origin + screenHref("explore") + "?screen=studio";
    if (screen === "tutorial" || screen === "research" || screen === "swarm") return location.href;
    if (!frame || !state.sourceId || state.sourceId === "auto") return `${location.origin}${location.pathname}${location.search}`;
    const keepProto = new URLSearchParams(location.search).has("prototype");
    const runMatch = runs.find((r) => r.id === state.sourceId);
    const isClassicMax = state.sourceId === CLASSIC_MAXED_CITY_ID || state.sourceId.startsWith("synthetic:max-");
    const citySlug = isClassicMax
      ? "max-eridu"
      : (frame.submission?.slug
        ?? runMatch?.communitySlug
        ?? (state.sourceId.startsWith("cities/") ? state.sourceId.slice("cities/".length).split("/")[0] : null));
    const runSlug = state.sourceId === IMPERIAL_MONUMENTS_SHOWCASE_ID ? "imperial-monuments-showcase" : (frame.isSynthetic ? frame.sourceId : frame.runName);
    const seatTag = state.selectedSeat ? agentName(state.selectedSeat) : null;
    const rivalParam =
      productionOpen && selectedRivalId
        ? selectedRivalId === RIVAL_ALL_LABS_ID
          ? RIVAL_ALL_LABS_ID
          : (runs.find((r) => r.id === selectedRivalId)?.name ?? null)
        : null;
    const rel = buildDeepLinkUrl(location.pathname, {
      run: runSlug,
      city: citySlug,
      era: effectiveAfterlifeDay != null ? "machine" : "swarm",
      act: effectiveAfterlifeDay != null ? 2 : 1,
      day: effectiveAfterlifeDay ?? frame.day,
      lens: state.view,
      panel: activePanel,
      agent: state.selectedSeat,
      seat: seatTag,
      zoom: skylineActive ? "skyline" : state.zoom,
      split: state.splitCompare,
      road: state.roadAppearance,
      lvl: state.levelPreviewOverride,
      rival: rivalParam,
      prod: productionOpen,
      keepPrototype: keepProto,
    });
    const url = new URL(rel,location.origin);
    const q = url.searchParams;
    if (state.atmospherePreset) q.set("sky", resolveSoundscapeAtmosphere(state.atmospherePreset));
    if (state.splitCompare) q.set("splitRatio",String(state.splitRatio));
    if(state.view==="score" || state.view==="custom"){
      q.set("layers",Object.entries(state.layers??defaults).filter(([,on])=>on).map(([k])=>k).join(","));
    }
    if (state.view==="trade" || state.view==="custom") {
      if (state.tradePathMode==="streets") q.set("paths","streets");
      if (state.tradeGood) q.set("good",state.tradeGood);
      if (state.cartFilter!=="all") q.set("cartFilter",state.cartFilter);
      if (state.tradeProducerGood!=="none") q.set("producers",state.tradeProducerGood);
    }
    if (state.view==="policies" && state.policyMetric!=="policies") q.set("metric",state.policyMetric);
    if (state.view==="signals" && state.signalFilter!=="all") q.set("signalFilter",state.signalFilter);
    return platformUrl(url, screen, {
      follow: directorMode === "follow" ? followedSeat : state.selectedSeat,
      beat: beat ?? (entry.day === (effectiveAfterlifeDay ?? frame.day) && entry.run === frame.runName ? entry.beat : null),
      curtain: state.splitCompare ? state.view : null,

      ...episode.link,
    });
  }, [
    screen, figure, frame?.sourceId, episode.link.ch, episode.link.t, episode.link.from, episode.link.beat, directorMode, followedSeat, beat,
    frame?.runName,
    frame?.day,
    frame?.isSynthetic,
    frame?.submission?.slug,
    state.tradeGood, state.cartFilter, state.tradePathMode, state.tradeProducerGood, state.signalFilter,
    state.layers, state.splitRatio, state.atmospherePreset, state.policyMetric,
    runs,
    state.sourceId,
    state.view,
    state.selectedSeat,
    state.zoom,
    state.splitCompare,
    state.roadAppearance,
    state.levelPreviewOverride,
    skylineActive,
    effectiveAfterlifeDay,
    activePanel,
    productionOpen,
    selectedRivalId,
  ]);

  // Debounce browser history.replaceState (180ms) so fast timeline scrubbing NEVER floods Chromium's history IPC limiter or flickers the URL bar!
  useEffect(() => {
    if (cityCovered || !["explore","watch"].includes(screen) || !frame || !state.sourceId || state.sourceId === "auto") return;
    const timer = window.setTimeout(() => {
      // While the next run loads, `frame` is still the previous city. Its address must not replace the requested one.
      if (loadingRef.current && frame.sourceId !== state.sourceId) return;
      try {
        const urlObj = new URL(currentCanonicalUrl);
        const nextRel = `${urlObj.pathname}${urlObj.search}`;
        if (`${location.pathname}${location.search}` !== nextRel) {
          window.history.replaceState(null, "", nextRel);
        }
      } catch { /* ignore history restrictions */ }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [frame, state.sourceId, currentCanonicalUrl, screen, cityCovered]);

  // Scalar catalog values for the active run so background 3.5s `runs` polls NEVER reset timeline loads or playback timers!
  const activeCatalogMatch = useMemo(
    () => runs.find((r) => r.id === state.sourceId) ?? null,
    [runs, state.sourceId],
  );
  const activeCatalogDays = activeCatalogMatch?.days ?? 100;
  const activeCatalogAfterlifeLastDay = activeCatalogMatch?.afterlifeLastDay ?? 0;

  // Lazily load lightweight per-day timeline summary for the full-width sparkline scrubber & Scores screen
  useEffect(() => {
    // Reading the timeline opens the full replay pack. Guided rooms only
    // need episode keyframes and the small published score series.
    if (outsideExplore || !state.sourceId || state.sourceId === "auto") return;
    let alive = true;
    const totalDays = frame?.totalDays ?? activeCatalogDays;
    loadTimelineSummary(state.sourceId, totalDays)
      .then((pts) => { if (alive) setTimeline(pts); })
      .catch(() => { if (alive) setTimeline([]); });
    return () => { alive = false; };
  }, [state.sourceId, frame?.totalDays, activeCatalogDays, outsideExplore]);

  // Reset Act I deadline clock whenever playback starts, speed changes, run changes, or a scrub drag finishes.
  useEffect(() => {
    if (state.playing && !isScrubbing) {
      lastAct1AdvanceTsRef.current = performance.now();
    }
  }, [state.playing, state.speed, state.sourceId, isScrubbing]);

  const inAct2Playback = afterlifeDay != null;

  // Keep `endOfRun` cleanly synced during manual Act II scrubbing without tearing down the Act II interval on every tick.
  useEffect(() => {
    if (afterlifeDay == null || !frame || frame.totalDays <= 1) return;
    const validAfter = isValidAfterlifeSeries(afterlifeSeries) ? afterlifeSeries : null;
    if (!validAfter) return;
    const atEnd = afterlifeDay >= validAfter.lastDay && validAfter.lastDay > frame.totalDays;
    setEndOfRun(atEnd);
    if (atEnd && stateRef.current.playing && !isScrubbingRef.current) {
      setState((prev) => (prev.playing ? { ...prev, playing: false } : prev));
    }
  }, [afterlifeDay, afterlifeSeries, frame?.totalDays]);

  // Authoritative Two-Act playback timer: smoothly advances Act I (1->100) AND valid Act II (101->lastRecordedDay);
  // suspends cleanly during active scrubbing without clobbering `state.playing`, and never depends on `runs` array identity!
  useEffect(() => {
    if (cityCovered) return;
    if (!frame || frame.totalDays <= 1) {
      setEndOfRun(false);
      return;
    }
    const validAfter = isValidAfterlifeSeries(afterlifeSeries) ? afterlifeSeries : null;
    const afterlifeRejected = Boolean(afterlifeSeries && !validAfter) || afterlifeLoad.status === "error";
    const maxAfter = validAfter ? validAfter.lastDay : (afterlifeRejected ? 0 : activeCatalogAfterlifeLastDay);
    const hasAfter = !afterlifeRejected && maxAfter > frame.totalDays;

    if (inAct2Playback) {
      if (afterlifeLoad.status === "error" || (afterlifeLoad.status === "ok" && !validAfter)) {
        setEndOfRun(false);
        if (state.playing) setState((prev) => (prev.playing ? { ...prev, playing: false } : prev));
        return;
      }
      if (afterlifeLoad.status !== "ok" || !validAfter) return;
      if (isScrubbing) return;
      if ((afterlifeDayRef.current ?? 0) >= maxAfter && maxAfter > frame.totalDays) {
        setEndOfRun(true);
        if (state.playing) setState((prev) => (prev.playing ? { ...prev, playing: false } : prev));
        return;
      }
      setEndOfRun(false);
      if (!state.playing) return;
      const { ms, step } = act2PlaybackStepSpec(state.speed);
      const timer = window.setInterval(() => {
        if (isScrubbingRef.current) return;
        setAfterlifeDay((prev) => {
          if (prev == null) return prev;
          const next = Math.min(maxAfter, prev + step);
          if (next >= maxAfter) {
            setEndOfRun(true);
            setState((cur) => (cur.playing ? { ...cur, playing: false } : cur));
          }
          return next;
        });
      }, ms);
      return () => clearInterval(timer);
    }

    // Suspend Act I ticks while the user is actively dragging the timeline scrubber (without mutating `state.playing`!).
    if (isScrubbing) return;

    // Sol #1 (P0 Race Gate): NEVER advance Act I or transition Act I -> Act II while the current day frame is mid-fetch or unsettled!
    if (loading || frame.day !== state.day) return;
    if (frame.eventsUnavailable) {
      if (state.playing) setState((prev) => (prev.playing ? { ...prev, playing: false } : prev));
      return;
    }

    if (state.day < frame.totalDays) {
      setEndOfRun(false);
    } else if (!hasAfter) {
      setEndOfRun(true);
      if (state.playing) setState((prev) => (prev.playing ? { ...prev, playing: false } : prev));
      return;
    } else {
      setEndOfRun(false);
    }
    if (!state.playing) return;

    const { ms, step } = act1PlaybackStepSpec(state.speed, frame.totalDays);
    // Warm the next step (and +2 steps at high speed) in RAM so 4×/8× hit cache in <2ms!
    if (state.day < frame.totalDays) {
      const nextStepDay = Math.min(frame.totalDays, state.day + step);
      const warm=(d:number)=>void warmPlaybackDay(state.sourceId,d,dayReader.submit)
        .then(next=>{
          const now=stateRef.current;
          if(!now.playing || now.sourceId!==state.sourceId)return;
          const imminent=now.speed===state.speed && now.day===state.day && d===nextStepDay;
          return sceneRef.current?.prepareFrame(next,imminent);
        })
        .catch(()=>{}); // On failure the visible request owns retry and pause.
      warm(nextStepDay);
      if (state.speed >= 4 && nextStepDay < frame.totalDays) {
        warm(Math.min(frame.totalDays, nextStepDay + step));
      }
    }

    const now = performance.now();
    const elapsed = lastAct1AdvanceTsRef.current > 0 ? Math.max(0, now - lastAct1AdvanceTsRef.current) : 0;
    // Subtract fetch/rebuild latency from the target beat (minimum 40ms paint yield so every frame visibly renders).
    const targetMs = state.day >= frame.totalDays && hasAfter ? Math.min(ms, 450) : ms;
    const delay = Math.max(40, Math.round(targetMs - elapsed));
    const timer = window.setTimeout(() => {
      if (loadingRef.current || isScrubbingRef.current) return;
      const curFrame = frameRef.current;
      if (!curFrame || curFrame.day !== stateRef.current.day) return;
      if (curFrame.eventsUnavailable) {
        setState((cur) => (cur.playing ? { ...cur, playing: false } : cur));
        return;
      }
      lastAct1AdvanceTsRef.current = performance.now();
      const maxDay = curFrame.totalDays;
      if (stateRef.current.day >= maxDay) {
        if (hasAfter) {
          setAfterlifeDay(maxDay + 1);
        } else {
          setEndOfRun(true);
          setState((cur) => (cur.playing ? { ...cur, playing: false } : cur));
        }
        return;
      }
      setState((prev) => ({ ...prev, day: Math.min(maxDay, prev.day + step) }));
    }, delay);
    return () => window.clearTimeout(timer);
  }, [
    cityCovered,
    state.playing,
    state.speed,
    state.day,
    isScrubbing,
    loading,
    frame?.day,
    frame?.totalDays,
    frame?.eventsUnavailable,
    inAct2Playback,
    afterlifeLoad.status,
    afterlifeSeries?.lastDay,
    activeCatalogAfterlifeLastDay,
    state.sourceId,
  ]);

  // Capture a stable snapshot of the clicked cart so advancing days never mutates the Cart Inspector into another trip
  useEffect(() => {
    if (!state.selectedCartId) {
      setSelectedCartSnap(null);
      return;
    }
    if (!frame) return;
    const live = frame.carts.find((c) => c.id === state.selectedCartId);
    if (live) {
      setSelectedCartSnap({ cart: live, dayCaptured: frame.day });
    }
  }, [state.selectedCartId, frame]);

  // Clear stale cart snapshot and Machine Era day ONLY when switching between distinct runs (preserve initial URL ?era=machine!)
  useEffect(() => {
    const prev = prevSourceRef.current;
    prevSourceRef.current = state.sourceId;
    setSelectedCartSnap(null);
    setEndOfRun(false);
    setTourIdx(-1);
    if (prev !== "auto" && prev !== state.sourceId) {
      // Guided views commit the destination run and its machine day together.
      if (roomRef.current !== "research" && roomRef.current !== "tutorial") setAfterlifeDay(null);
      setAfterlifeLoad({ status: "idle", series: null });
      setClampedNotice(null);
    }
  }, [state.sourceId]);

  // Watch owns its lighting and keeps the recorded Day 100 layout throughout Act II.
  useEffect(() => {
    const sc = sceneRef.current as (MountedObservatoryScene & {
      setMachineEraVisual?: (st: MachineEraVisualState) => void;
    }) | null;
    if (!sc?.setMachineEraVisual) return;
    if (screen === "watch") {
      sc.setMachineEraVisual({ active: false, progress: 0, regime: "none", gainRatio: 1, scoreMultiplier: 1, peakScoreMultiplier: 1 });
      return;
    }
    const total = Math.max(1, frame?.totalDays ?? 100);
    const validAfter = isValidAfterlifeSeries(afterlifeSeries) ? afterlifeSeries : null;
    // Sync scene inference state with Act II Machine Era (unless mid-ceremony "shutting")
    if (!lastThoughtActiveRef.current && !researchLightsOut.current && screen !== "tutorial") {
      if (afterlifeDay != null && afterlifeDay > total && validAfter) {
        sc.setInferenceState?.("machine");
      } else if (!frame || frame.day < total || !ceremonyShownRunsRef.current.has(frame.sourceId)) {
        sc.setInferenceState?.("live");
      }
    }
    if (afterlifeDay == null || afterlifeDay <= total || !validAfter) {
      sc.setMachineEraVisual({ active: false, progress: 0, regime: "none", gainRatio: 1, scoreMultiplier: 1, peakScoreMultiplier: 1 });
      return;
    }
    // R35 + Sol R3 P0-1: Strictly causal Act II visual state + causal peakScoreMultiplier derived ONLY from observed points `<= afterlifeDay` (zero future lookahead on rewind!).
    const causal = computeCausalAct2VisualState(validAfter, afterlifeDay, total);
    sc.setMachineEraVisual({ active: true, ...causal });
  }, [screen, afterlifeDay, afterlifeSeries, frame?.totalDays]);

  const jumpToSeat = useCallback((seat: string, tab?: CharacterCardTab, msgId?: string | null) => {
    const v = stateRef.current.view;
    if (tab) setCharacterInitialTab(tab);
    else setCharacterInitialTab(v === "policies" ? "policies" : v === "agents" ? "talk" : "trace");
    setFocusMessageId(msgId ?? null);
    setStudyOpen(false);
    setEast({ mode: "agent", collapsed: false });
    if (typeof window !== "undefined" && window.innerWidth < 900) {
      setDockOpen(false);
      setRailMenu("none");
      setSeatDirectoryOpen(false);
    }
    patchState({ selectedSeat: seat, selectedCartId: null, selectedBuilding: null, searchQuery: "" });
    setSearchFocused(false);
    sceneRef.current?.focusSeat(seat);
  }, [patchState]);

  const inspectPolicy = useCallback((seat: string, policyId: string) => {
    setCharacterInitialTab("policies");
    patchState({ selectedSeat: seat, selectedPolicyId: policyId, selectedCartId: null, selectedBuilding: null });
    sceneRef.current?.focusSeat(seat);
  }, [patchState]);

  const triggerZoom = useCallback((zoom: ZoomTier) => {
    setSkylineActive(false);
    setActiveCameraPreset(null);
    patchState({ zoom });
    sceneRef.current?.setCameraPreset(zoom);
  }, [patchState]);

  const triggerSkylineCamera = useCallback(() => {
    setSkylineActive(true);
    setActiveCameraPreset(null);
    const sc = sceneRef.current as (MountedObservatoryScene & { setCameraPreset?: (preset: string) => void }) | null;
    sc?.setCameraPreset?.("skyline");
  }, []);

  // Honor `?zoom=skyline` deep links as soon as the initial 3D frame is mounted.
  const appliedInitialSkylineRef = useRef(false);
  useEffect(() => {
    if (!frame || appliedInitialSkylineRef.current) return;
    if (initMetaRef.current?.skylineZoom) {
      appliedInitialSkylineRef.current = true;
      const t = window.setTimeout(() => triggerSkylineCamera(), 120);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [frame, triggerSkylineCamera]);

  // Capture camera and episode time together when Share opens, including while following.
  const framedLink = useMemo(() => {
    const camera = sceneRef.current;
    if (!shareOpen || !camera) return currentCanonicalUrl;
    const snap = screen === "watch" ? episode.engine?.getState() : null;
    return platformUrl(new URL(currentCanonicalUrl), screen, {
      pose: camera.getCameraPose().map(x => x.toFixed(3)).join(","),
      ...(snap && { ep: story.number, ch: snap.chapterIndex, t: snap.chapterLocalSec, beat: snap.activeCaption?.id }),
    });
  }, [shareOpen, currentCanonicalUrl, screen, episode.engine]);
  const copySharePermalink = useCallback(async () => {
    try {
      if (!navigator.clipboard) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(framedLink);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 1800);
    } catch {
      document.querySelector<HTMLInputElement>("#obs-share-url-input")?.select();
    }
  }, [framedLink]);

  const buildStudioCardMeta = useCallback((): StudioCardMeta => {
    const curFrame = frameRef.current;
    const afterDay = afterlifeDayRef.current;
    const isAct2 = afterDay != null;
    const activeDay = afterDay ?? curFrame?.day ?? stateRef.current.day;
    const act1Total = curFrame?.totalDays ?? stateRef.current.day;
    const runMatch = runsRef.current.find((r) => r.id === stateRef.current.sourceId);
    const enriched = runMatch ? enrichRunOption(runMatch) : null;
    const totalHorizon = isAct2
      ? Math.max(400, curFrame?.afterlife?.lastDay ?? enriched?.afterlifeLastDay ?? afterDay!)
      : act1Total;
    const isMaxShowcase =
      stateRef.current.sourceId === CLASSIC_MAXED_CITY_ID ||
      stateRef.current.sourceId.startsWith("synthetic:max-");
    const modelName = isMaxShowcase
      ? CLASSIC_MAXED_CITY_NAME
      : (enriched?.displayTitle ?? enriched?.modelName ?? curFrame?.modelName ?? curFrame?.runName ?? "ERiDU City");
    const labName = isMaxShowcase ? "Classic ERiDU" : (enriched?.labName ?? null);
    const labColor = isMaxShowcase ? "#d9a24b" : (enriched?.labColor ?? "#d9a24b");
    const act2Valid = isAct2 && curFrame?.afterlife && isValidAfterlifeSeries(curFrame.afterlife);
    const act2Pt = act2Valid
      ? curFrame!.afterlife!.points.find((p) => p.day === afterDay) ?? null
      : null;
    const scoreText = isAct2
      ? (act2Pt ? fmtStat(act2Pt.score) : "…")
      : (curFrame?.score != null && Number.isFinite(curFrame.score) ? fmtStat(curFrame.score) : "…");
    const d100 = curFrame?.afterlife?.d100Score ?? curFrame?.score ?? 0;
    const multText = isAct2 && act2Pt && d100 > 0
      ? `${(act2Pt.score / d100).toFixed(act2Pt.score / d100 >= 10 ? 1 : 2)}×`
      : null;
    const viewLabel = INFO_VIEWS.find((v) => v.id === stateRef.current.view)?.label ?? "City";

    // C4-EX-3: Live cross-lab strategic-gap comparison pills + wealth trajectory sparkline
    const activeScoreNum = isAct2 ? (act2Pt?.score ?? Number.NaN) : (curFrame?.score ?? Number.NaN);
    const curRivalOptions = rivalOptionsRef.current;
    const activeRivals =
      selectedRivalId === RIVAL_ALL_LABS_ID
        ? selectTopDistinctLabRivals(curRivalOptions, 3, isAct2)
        : selectedRivalId
          ? curRivalOptions.filter((r) => r.sourceId === selectedRivalId)
          : [];
    const rivalGaps: StudioCardRivalGap[] = [];
    for (const r of activeRivals) {
      const rLastDay = r.act2Series?.lastDay ?? r.afterlifeLastDay ?? null;
      if (isAct2 && r.stallVerified && rLastDay != null && activeDay > rLastDay) {
        rivalGaps.push({ label: r.shortLabel, gapText: `Stalled D${rLastDay}`, color: r.color });
        continue;
      }
      const rVal = isAct2
        ? (r.act2Series?.points.find((p) => p.day === activeDay)?.score ?? null)
        : (r.act1Points?.find((p) => p.day === activeDay)?.score ?? null);
      if (rVal != null && Number.isFinite(rVal) && rVal > 0 && Number.isFinite(activeScoreNum) && activeScoreNum > 0) {
        rivalGaps.push({ label: r.shortLabel, gapText: formatGapRatio(activeScoreNum / rVal), color: r.color });
      }
    }

    const rawSeries: Array<{ day: number; score: number }> =
      isAct2 && act2Valid && curFrame!.afterlife!.points.length >= 2
        ? curFrame!.afterlife!.points.map((p) => ({ day: p.day, score: p.score }))
        : timeline.map((p) => ({ day: p.day, score: p.score }));
    const sparkline: number[] = [];
    let sparklineActiveIdx: number | undefined;
    if (rawSeries.length >= 2) {
      const step = Math.max(1, Math.floor(rawSeries.length / 44));
      let bestDist = Infinity;
      for (let i = 0; i < rawSeries.length; i += step) {
        const pt = rawSeries[i]!;
        if (!Number.isFinite(pt.score)) continue;
        const idx = sparkline.length;
        sparkline.push(pt.score);
        const dist = Math.abs(pt.day - activeDay);
        if (dist < bestDist) { bestDist = dist; sparklineActiveIdx = idx; }
      }
      const tail = rawSeries[rawSeries.length - 1]!;
      if (Number.isFinite(tail.score) && (rawSeries.length - 1) % step !== 0) {
        const idx = sparkline.length;
        sparkline.push(tail.score);
        if (Math.abs(tail.day - activeDay) < bestDist) sparklineActiveIdx = idx;
      }
    }

    return {
      modelName,
      labName,
      labColor,
      runName: curFrame?.runName ?? "city",
      agents: curFrame?.agentCount ?? enriched?.agents ?? null,
      day: activeDay,
      totalDays: totalHorizon,
      isAct2,
      scoreText,
      multText,
      llmCallsText: isAct2
        ? (act2Valid ? "0 LLM Calls" : "Autonomous Machine")
        : (/^sandbox-/i.test(curFrame?.runName ?? runMatch?.name ?? "") || /^mock:/i.test(enriched?.rawModel ?? ""))
          ? "0 API Keys (Bot)"
          : "LLM Swarm",
      viewLabel,
      splitCompare: stateRef.current.splitCompare,
      ...(rivalGaps.length > 0 ? { rivalGaps } : {}),
      ...(sparkline.length >= 2 ? { sparkline, sparklineActiveIdx } : {}),
      permalink: framedLink,
      emblemUrl: resolvePublicUrl("/brand/open-eridu-sun-mark.svg"),
    };
  }, [framedLink, selectedRivalId, timeline]);

  const copyShareSummary = useCallback(() => {
    try {
      const meta = buildStudioCardMeta();
      void import("./studio-card").then(({ formatShareSummary }) => {
        const blurb = formatShareSummary(meta);
        void navigator.clipboard?.writeText(blurb);
        setSummaryCopied(true);
        window.setTimeout(() => setSummaryCopied(false), 2000);
      });
    } catch { /* ignore clipboard denial */ }
  }, [buildStudioCardMeta]);

  const copyShareBibtex = useCallback(() => {
    try {
      const curFrame = frameRef.current;
      const afterDay = afterlifeDayRef.current;
      const isAct2 = afterDay != null;
      const runMatch = runsRef.current.find((r) => r.id === stateRef.current.sourceId);
      const enriched = runMatch ? enrichRunOption(runMatch) : null;
      const activeDay = afterDay ?? curFrame?.day ?? stateRef.current.day;
      const act2Valid = isAct2 && curFrame?.afterlife && isValidAfterlifeSeries(curFrame.afterlife);
      const act2Pt = act2Valid
        ? curFrame!.afterlife!.points.find((p) => p.day === afterDay) ?? null
        : null;
      const scoreVal = isAct2
        ? (act2Pt?.score ?? undefined)
        : (curFrame?.score != null && Number.isFinite(curFrame.score) ? curFrame.score : undefined);
      const runName = curFrame?.runName ?? runMatch?.name ?? undefined;
      const rawModelId = enriched?.rawModel ?? curFrame?.modelName ?? undefined;
      const isSandboxRun = Boolean(
        /^sandbox-/i.test(runName ?? "") || /^mock:/i.test(rawModelId ?? ""),
      );
      const liveMeta = getLiveRunMeta(runMatch);
      const bibtex = buildBibtexCitation({
        runName,
        title: curFrame?.submission?.title ?? enriched?.displayTitle ?? enriched?.modelName ?? undefined,
        modelId: rawModelId,
        pinStatus: enriched?.pinStatus,
        seed: runMatch?.seed != null ? String(runMatch.seed) : undefined,
        rulesSha: curFrame?.submission?.bundleSha256 ?? curFrame?.rulesSha ?? undefined,
        day: activeDay,
        score: scoreVal,
        isSandbox: isSandboxRun,
        isLive: liveMeta.isLive || /(?:^|\/)live\/?$/i.test(stateRef.current.sourceId),
        committedDays: liveMeta.isLive ? liveMeta.committed : activeDay,
        targetDays: liveMeta.isLive ? liveMeta.target : (curFrame?.totalDays ?? activeDay),
      });
      void navigator.clipboard?.writeText(bibtex);
      setBibtexCopied(true);
      window.setTimeout(() => setBibtexCopied(false), 2000);
    } catch { /* ignore clipboard denial */ }
  }, []);

  const captureStill = useCallback(() => {
    const sc = sceneRef.current as (MountedObservatoryScene & { captureSnapshotPng?: () => string | null }) | null;
    const rawUrl = sc?.captureSnapshotPng?.() ?? sc?.captureDataUrl?.();
    if (!rawUrl) return;
    const meta = buildStudioCardMeta();
    const filename = `eridu-${VERSION}-${meta.runName}-${meta.isAct2 ? `m${meta.day}` : `d${meta.day}`}-${stateRef.current.view}.png`;

    const download = (href: string) => {
      const a = document.createElement("a");
      a.href = href;
      a.download = filename;
      a.click();
    };

    setStudioCardBusy(true);
    void import("./studio-card")
      .then(({ composeStudioCardPng }) => composeStudioCardPng(rawUrl, meta))
      .then((cardUrl) => download(cardUrl))
      .catch(() => download(rawUrl))
      .finally(() => setStudioCardBusy(false));
  }, [buildStudioCardMeta]);

  const showBrassToast = useCallback((eyebrow: string, title: string, detail?: string, accentHex?: string) => {
    if (brassToastTimerRef.current != null) window.clearTimeout(brassToastTimerRef.current);
    setBrassToast({ key: Date.now() + Math.random(), eyebrow, title, detail, accentHex });
    brassToastTimerRef.current = window.setTimeout(() => {
      setBrassToast(null);
      brassToastTimerRef.current = null;
    }, 2400);
  }, []);

  useEffect(() => () => {
    if (brassToastTimerRef.current != null) window.clearTimeout(brassToastTimerRef.current);
  }, []);

  const stopWelcomeTour = useCallback(() => {
    for (const id of welcomeTourTimersRef.current) window.clearTimeout(id);
    welcomeTourTimersRef.current = [];
    const wasActive = reelActiveRef.current;
    reelActiveRef.current = false;
    setReelCaption(null);
    if (wasActive && reelSavedPositionRef.current) {
      const saved = reelSavedPositionRef.current;
      reelSavedPositionRef.current = null;
      setAfterlifeDay(saved.afterlifeDay);
      patchState({ day: saved.day, playing: false });
    }
  }, [patchState]);

  // ── Wave 3 Director Shot Executor, Chronicle, Opening Flight, Day-100 Ceremony, Highlight Reel & Follow POV ──
  const pushChronicleBeats = useCallback((beats: readonly StoryBeat[], replaceVisible = false) => {
    if (!beats.length) return;
    const curAgents = frameRef.current?.agents;
    const named = beats.map((b) => ({ ...b, title: formatAgentMentions(b.title, curAgents), line: formatAgentMentions(b.line, curAgents) }));
    const now = Date.now();
    setChronicleLog((prev) => {
      const seen = new Set(prev.map((b) => b.id));
      const added = named.filter((b) => !seen.has(b.id));
      if (!added.length) return prev;
      return [...added, ...prev].slice(0, 120);
    });
    setChronicleVisible((prev) => {
      const next = replaceVisible ? [] : [...prev.filter((x) => x.expiresAt > now)];
      const seen = new Set(next.map((x) => x.beat.id));
      for (const b of named) {
        if (seen.has(b.id)) continue;
        seen.add(b.id);
        next.unshift({ beat: b, expiresAt: now + 7_000 });
      }
      return next.slice(0, 3);
    });
  }, []);

  const executeDirectorShot = useCallback((shot: DirectorShot) => {
    const sc = sceneRef.current;
    if (!sc) return;
    // Apply optional Sprint 2 layer/filter/curtain/atmosphere choreography when enabled on Director
    if (shot.atmosphereHint) {
      sc.setAtmospherePreset(shot.atmosphereHint);
      patchState({ atmospherePreset: shot.atmosphereHint });
    }
    if (shot.recommendedFilter) {
      applyCustomFilterConfig(fromStoryboardCustomFilter(shot.recommendedFilter));
    } else if (shot.recommendedView) {
      patchState({ view: shot.recommendedView });
    }
    if (shot.curtainSweep) {
      const sweepScene = sc as MountedObservatoryScene & {
        setCurtainSplit?: (enabled: boolean, x: number, rightView?: InfoView) => void;
      };
      sweepScene.setCurtainSplit?.(true, shot.curtainSweep.to, shot.curtainSweep.rightView);
      patchState({
        splitCompare: true,
        splitRatio: clampCurtainRatio(shot.curtainSweep.to),
        view: shot.curtainSweep.rightView,
      });
    }
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const ease: "glide" | "cut" = reduced ? "cut" : shot.ease;
    const durationMs = reduced ? 400 : shot.durationMs;

    if (sc.directShot) {
      let target: [number, number, number] = [0, 8, 0];
      let distance = 195;
      let yawDeg = 32;
      let pitchDeg = 28;
      if (shot.focus.kind === "seat" && shot.focus.seat) {
        const anchor = sc.getSeatAnchor?.(shot.focus.seat);
        if (anchor) {
          target = [anchor.pos[0], Math.max(4, anchor.pos[1] + 4), anchor.pos[2]];
          distance = Math.max(66, Math.min(110, anchor.radius * 4.4));
          yawDeg = 38;
          pitchDeg = 30;
        } else {
          sc.focusSeat(shot.focus.seat);
          return;
        }
      } else if (shot.focus.kind === "castle") {
        const anchor = sc.getCastleAnchor?.();
        if (anchor) {
          target = [anchor.pos[0], Math.max(8, anchor.pos[1] + 6), anchor.pos[2]];
          distance = Math.max(88, Math.min(138, anchor.radius * 4.8));
          yawDeg = 24;
          pitchDeg = 26;
        } else {
          sc.setCameraPreset("citadel");
          return;
        }
      } else if (shot.focus.pos) {
        target = [...shot.focus.pos];
        distance = 175;
      }
      const opts: DirectShotOptions = {
        target,
        distance,
        yawDeg,
        pitchDeg,
        durationMs,
        ease,
        orbitDegPerSec: reduced ? 0 : shot.orbitDegPerSec,
      };
      void sc.directShot(opts);
      return;
    }

    if (shot.focus.kind === "seat" && shot.focus.seat) sc.focusSeat(shot.focus.seat);
    else if (shot.focus.kind === "castle") sc.setCameraPreset("citadel");
    else sc.setCameraPreset("overview");
  }, [applyCustomFilterConfig, patchState]);

  const runOpeningFlight = useCallback(() => {
    if (initialFlightRanRef.current) return;
    initialFlightRanRef.current = true;
    const sc = sceneRef.current;
    if (!sc?.directShot) return;
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      sc.setCameraPreset("overview");
      return;
    }
    const castle = sc.getCastleAnchor?.();
    const cx = castle?.pos[0] ?? 0;
    const cz = castle?.pos[2] ?? 0;
    // Astra §3: 4 to 6s motivated opening valley flight (river valley -> harbor/bridge -> citadel reveal -> stable 3/4 view)
    void sc
      .directShot({
        target: [cx - 42, 6, cz + 56],
        distance: 235,
        yawDeg: -22,
        pitchDeg: 22,
        durationMs: 1800,
        ease: "glide",
        orbitDegPerSec: 1.8,
      })
      .then(() =>
        sc.directShot?.({
          target: [cx, 10, cz],
          distance: 188,
          yawDeg: 26,
          pitchDeg: 28,
          durationMs: 2600,
          ease: "glide",
          orbitDegPerSec: 0,
        }),
      );
  }, []);

  useEffect(() => {
    const alreadyRevealed =
      !isArriving() ||
      (typeof document !== "undefined" && !document.getElementById("arrival"));
    if (alreadyRevealed) setDoorReady(true);
    const unsubReveal = onArrivalReveal(() => setDoorReady(true));
    const unsubComplete = onArrivalComplete(() => {
      setDoorReady(true);
      if (!outsideExplore && !initMetaRef.current?.skylineZoom && !entry.pose && !entry.follow && !entry.from) {
        runOpeningFlight();
      }
    });
    return () => { unsubReveal(); unsubComplete(); };
  }, [runOpeningFlight, outsideExplore]);

  const finishLastThoughtCeremony = useCallback((advanceToAct2: boolean) => {
    if (ceremonyTimerRef.current != null) {
      window.clearTimeout(ceremonyTimerRef.current);
      ceremonyTimerRef.current = null;
    }
    const curCeremony = lastThoughtState;
    setLastThoughtState(null);
    const sc = sceneRef.current;
    const shouldEnterAct2 = advanceToAct2 && Boolean(curCeremony?.hasContinuation);
    if (shouldEnterAct2) {
      sc?.setInferenceState?.("machine");
      const nextDay = (curCeremony?.day ?? frameRef.current?.totalDays ?? 100) + 1;
      setAfterlifeDay(nextDay);
      patchState({ playing: true });
    }
    // When !hasContinuation: stay in the quiet dimmed end state (never relight the minds after "they went quiet"!).
  }, [lastThoughtState, patchState]);

  const startLastThoughtCeremony = useCallback((f: ResearchDayFrame, hasContinuation: boolean) => {
    if (ceremonyShownRunsRef.current.has(f.sourceId)) return;
    ceremonyShownRunsRef.current.add(f.sourceId);
    stopWelcomeTour();
    patchState({ playing: false });
    setLastThoughtState({
      agentCount: f.agentCount,
      totalPolicies: f.totalPolicies,
      day: f.totalDays,
      hasContinuation,
    });

    const sc = sceneRef.current;
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const awakeOrder = f.agents
      .filter((a) => a.awake)
      .sort((a, b) => a.index - b.index)
      .map((a) => a.seat);
    const dimOrder = awakeOrder.length > 0 ? awakeOrder : f.agents.map((a) => a.seat);
    sc?.setInferenceState?.("shutting", { order: dimOrder, durationMs: reduced ? 400 : 3200 });
    soundscape.playActTransition(true);
    if (sc?.directShot) {
      const castle = sc.getCastleAnchor?.();
      void sc.directShot({
        target: castle ? [castle.pos[0], Math.max(10, castle.pos[1] + 6), castle.pos[2]] : [0, 12, 0],
        distance: 205,
        yawDeg: 30,
        pitchDeg: 22,
        durationMs: reduced ? 400 : 2200,
        ease: reduced ? "cut" : "glide",
        orbitDegPerSec: reduced ? 0 : 2.2,
      });
    } else {
      sc?.setCameraPreset("skyline");
    }

    if (ceremonyTimerRef.current != null) window.clearTimeout(ceremonyTimerRef.current);
    ceremonyTimerRef.current = window.setTimeout(() => {
      ceremonyTimerRef.current = null;
      setLastThoughtState(null);
      if (hasContinuation) {
        sceneRef.current?.setInferenceState?.("machine");
        setAfterlifeDay(f.totalDays + 1);
        patchState({ playing: true });
      }
      // Without Act II continuation: hold the quiet dimmed state (lights out, no machine glow).
    }, reduced ? 2800 : 6200);
  }, [patchState, stopWelcomeTour]);

  useEffect(() => () => {
    if (ceremonyTimerRef.current != null) window.clearTimeout(ceremonyTimerRef.current);
    if (branchVeilTimerRef.current != null) window.clearTimeout(branchVeilTimerRef.current);
    if (branchCardTimerRef.current != null) window.clearTimeout(branchCardTimerRef.current);
  }, []);

  // Subscribe to scene.onUserCameraInput: disengage opt-in Auto-camera immediately on manual pan/drag/scroll (never auto-resume hijack)
  useEffect(() => {
    const sc = sceneRef.current;
    if (!sc || outsideExplore || episode.inside) return;
    const handleInput = () => {
      stopWelcomeTour();
      if (autoCameraRef.current || directorStateRef.current.mode === "director") {
        autoCameraRef.current = false;
        setAutoCamera(false);
        const res = stepDirector(directorStateRef.current, { type: "set_mode", mode: "free", followSeat: null }, Date.now());
        directorStateRef.current = res.state;
        setDirectorMode("free");
        setDirectorYieldSec(0);
        return;
      }
      if (directorStateRef.current.mode === "follow") {
        const res = stepDirector(directorStateRef.current, { type: "user_input" }, Date.now());
        directorStateRef.current = res.state;
        setDirectorYieldSec(res.yieldRemainingSec);
      }
    };
    const unsubScene = sc.onUserCameraInput?.(handleInput);
    const canvas = canvasRef.current;
    const onCanvasInput = () => { if (!unsubScene) handleInput(); };
    canvas?.addEventListener("pointerdown", onCanvasInput, { passive: true });
    canvas?.addEventListener("wheel", onCanvasInput, { passive: true });
    return () => {
      unsubScene?.();
      canvas?.removeEventListener("pointerdown", onCanvasInput);
      canvas?.removeEventListener("wheel", onCanvasInput);
    };
  }, [sceneRequested, stopWelcomeTour, outsideExplore, episode.inside]);

  // Sync Director playing & speed state + 1s heartbeat (Follow-mode yield countdown only · never hijacks Explore camera!)
  useEffect(() => {
    let cur = directorStateRef.current;
    cur = stepDirector(cur, { type: "set_speed", speed: state.speed }, Date.now()).state;
    cur = stepDirector(cur, { type: "set_playing", playing: state.playing }, Date.now()).state;
    directorStateRef.current = cur;
  }, [state.speed, state.playing]);
  useEffect(() => {
    const mode = !doorReady ? "arrival" : screen === "watch" ? "episode" : screen === "home" ? "home"
      : effectiveAfterlifeDay != null ? "act2" : "act1";
    soundscape.setMode(mode);
    soundscape.setAtmosphere(state.atmospherePreset ?? DEFAULT_ATMOSPHERE_PRESET);
    soundscape.setAmbientActive(!loadError && !archiveOpen && (mode === "episode" ? episode.context.playing : true));
    const awakeCount = frame ? frame.agents.filter((a) => a.awake).length : 20;
    coastalAmbienceSfx.updateScene({
      act: effectiveAfterlifeDay != null ? "act2" : "act1",
      atmosphere: state.atmospherePreset ?? DEFAULT_ATMOSPHERE_PRESET,
      activePopulation: awakeCount,
    });
  }, [doorReady, screen, effectiveAfterlifeDay != null, state.atmospherePreset, episode.context.playing, loadError, archiveOpen, frame?.day]);

  // Sync warm world ambient MP3 beds with Episode 1 chapter pacing (off outside Watch)
  useEffect(() => {
    if (screen !== "watch" || !episode.context.playing) {
      soundscape.setEpisodeWorldScene("off", 0.9);
      return;
    }
    const ch = episode.context.chapter;
    if (ch <= 1) soundscape.setEpisodeWorldScene("dawn", 1.2);
    else if (ch <= 3) soundscape.setEpisodeWorldScene("settlement", 1.4);
    else if (ch <= 5) soundscape.setEpisodeWorldScene("street", 1.4);
    else soundscape.setEpisodeWorldScene("sea_only", 1.6);
  }, [screen, episode.context.playing, episode.context.chapter]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now();
      setChronicleVisible((prev) => {
        const next = prev.filter((x) => x.expiresAt > now);
        return next.length === prev.length ? prev : next;
      });
      if (directorStateRef.current.mode === "follow") {
        const res = stepDirector(directorStateRef.current, { type: "tick" }, now);
        directorStateRef.current = res.state;
        setDirectorYieldSec(res.yieldRemainingSec);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Reset Director beat history strictly on run switch (never derive beats across run changes; keep Auto-camera off!)
  useEffect(() => {
    prevBeatFrameRef.current = null;
    setPrevFollowFrame(null);
    trailingCartCountsRef.current = [];
    knownGuildSeatsRef.current = new Set();
    lastLeaderSeatRef.current = null;
    prevAfterlifeDayRef.current = null;
    setChronicleLog([]);
    setChronicleVisible([]);
    setFollowedSeat(null);
    setFollowAgentCam(false);
    autoCameraRef.current = false;
    setAutoCamera(false);
    sceneRef.current?.setAutoCamera?.(false);
    const now = Date.now();
    const resetRes = stepDirector(directorStateRef.current, { type: "reset" }, now);
    const freeRes = stepDirector(resetRes.state, { type: "set_mode", mode: "free", followSeat: null }, now);
    directorStateRef.current = freeRes.state;
    setDirectorMode("free");
    setDirectorYieldSec(0);
  }, [state.sourceId]);

  // Real Frame-Delta StoryBeat pipeline (Directive #65 & #84: day+1 playback -> deriveBeats, >1d forward seek -> summarizeSeek, rewind -> [])
  useEffect(() => {
    if (!frame || outsideExplore) return;
    const prev = prevBeatFrameRef.current;
    if (!prev || prev.sourceId !== frame.sourceId) {
      prevBeatFrameRef.current = frame;
      setPrevFollowFrame(null);
      trailingCartCountsRef.current = [frame.carts?.length ?? 0];
      const guilds = new Set<string>();
      for (const a of frame.agents) if (a.guildHallCount > 0) guilds.add(a.seat);
      knownGuildSeatsRef.current = guilds;
      const top = [...frame.agents].sort((a, b) => b.wealth - a.wealth || a.index - b.index)[0];
      lastLeaderSeatRef.current = top?.seat ?? null;
      return;
    }
    if (prev.day === frame.day) return;

    const deltaDays = frame.day - prev.day;
    setPrevFollowFrame(prev);
    prevBeatFrameRef.current = frame;

    if (deltaDays === 1) {
      const beats = deriveBeats(prev, frame, {
        trailingCartCounts: trailingCartCountsRef.current,
        followSeat: directorStateRef.current.mode === "follow" ? followedSeat : null,
        knownGuildSeats: knownGuildSeatsRef.current,
        lastLeaderSeat: lastLeaderSeatRef.current,
      });
      trailingCartCountsRef.current = [...trailingCartCountsRef.current, frame.carts?.length ?? 0].slice(-3);
      for (const a of frame.agents) if (a.guildHallCount > 0) knownGuildSeatsRef.current.add(a.seat);
      const top = [...frame.agents].sort((a, b) => b.wealth - a.wealth || a.index - b.index)[0];
      if (top) lastLeaderSeatRef.current = top.seat;

      if (beats.length > 0) {
        const res = stepDirector(directorStateRef.current, { type: "beats", beats }, Date.now());
        directorStateRef.current = res.state;
        setDirectorYieldSec(res.yieldRemainingSec);
        pushChronicleBeats(res.chronicleBeats);

        const topBeat = beats[0]!;
        const hasShutoff = beats.some((b) => b.kind === "inference_shutoff");
        if (hasShutoff && stateRef.current.playing && !ceremonyShownRunsRef.current.has(frame.sourceId)) {
          const validAfter = isValidAfterlifeSeries(afterlifeSeriesRef.current) ? afterlifeSeriesRef.current : null;
          const catMax = runsRef.current.find((r) => r.id === frame.sourceId)?.afterlifeLastDay ?? 0;
          const hasCont = Boolean((validAfter && validAfter.lastDay > frame.totalDays) || catMax > frame.totalDays);
          startLastThoughtCeremony(frame, hasCont);
        } else {
          soundscape.playStoryBeat(topBeat);
          const sc = sceneRef.current;
          const flourishMap: Partial<Record<StoryBeat["kind"], FlourishKind>> = {
            castle_up: "castle_up",
            monument_done: "monument_done",
            first_guild: "first_guild",
            rank_change: "rank_leader",
          };
          const fl = flourishMap[topBeat.kind];
          if (fl && sc?.flourish) {
            sc.flourish(fl, topBeat.focus);
          }
          if (
            autoCameraRef.current &&
            !lastThoughtActiveRef.current &&
            !archiveOpen &&
            !scoresOpen &&
            hubSection === null &&
            !outsideExplore
          ) {
            sceneRef.current?.focusChronicleEvent?.({
              label: topBeat.focus.kind === "castle" ? "Citadel" : topBeat.title,
              seat: topBeat.seat ?? topBeat.focus.seat ?? null,
              worldPos: topBeat.focus.pos ?? null,
              category:
                topBeat.kind === "castle_up" || topBeat.kind === "monument_done" || topBeat.kind === "monument_started"
                  ? "citadel"
                  : topBeat.kind === "policy_surge"
                    ? "policy"
                    : topBeat.kind === "trade_boom"
                      ? "trade"
                      : topBeat.kind === "first_guild" || topBeat.kind === "tower_rises"
                        ? "building"
                        : "speech",
            });
          }
        }
      }
    } else if (Math.abs(deltaDays) > 2) {
      setChronicleVisible([]);
    } else if (deltaDays > 1 && !reelActiveRef.current) {
      const summary = summarizeSeek(prev, frame);
      if (summary) pushChronicleBeats([summary]);
    }
  }, [
    frame,
    followedSeat,
    pushChronicleBeats,
    executeDirectorShot,
    startLastThoughtCeremony,
    archiveOpen,
    scoresOpen,
    hubSection,
    outsideExplore,
  ]);

  // Act II Machine Era StoryBeats (running on code alone · drives Chronicle + Director camera cuts!)
  useEffect(() => {
    const validAfter = isValidAfterlifeSeries(afterlifeSeries) ? afterlifeSeries : null;
    if (outsideExplore || effectiveAfterlifeDay == null || !validAfter) {
      prevAfterlifeDayRef.current = null;
      return;
    }
    const prevD = prevAfterlifeDayRef.current;
    prevAfterlifeDayRef.current = effectiveAfterlifeDay;
    if (prevD == null || effectiveAfterlifeDay <= prevD) return;
    const directJump = Math.abs(effectiveAfterlifeDay - prevD) > 2;
    if (directJump) setChronicleVisible([]);
    const beats = resolveAct2TransitionBeats(validAfter, prevD, effectiveAfterlifeDay, deriveMachineBeats(validAfter, prevD, effectiveAfterlifeDay)).beats;
    if (!beats.length) return;
    const res = stepDirector(directorStateRef.current, { type: "beats", beats }, Date.now());
    directorStateRef.current = res.state;
    setDirectorYieldSec(res.yieldRemainingSec);
    pushChronicleBeats(res.chronicleBeats, directJump);
    soundscape.playStoryBeat(beats[0]!);
    if (
      autoCameraRef.current &&
      !lastThoughtActiveRef.current &&
      !archiveOpen &&
      !scoresOpen &&
      hubSection === null &&
      !outsideExplore
    ) {
      const topAct2 = beats[0]!;
      sceneRef.current?.focusChronicleEvent?.({
        label: topAct2.focus.kind === "castle" ? "Citadel" : topAct2.title,
        seat: topAct2.seat ?? topAct2.focus.seat ?? null,
        worldPos: topAct2.focus.pos ?? null,
        category: "policy",
      });
    }
  }, [
    effectiveAfterlifeDay,
    afterlifeSeries,
    pushChronicleBeats,
    executeDirectorShot,
    archiveOpen,
    scoresOpen,
    hubSection,
    outsideExplore,
  ]);

  // Follow Agent Live POV · Part A: Smooth 30° chase orbit issued ONLY on follow start, seat change, or yield expiry edge (zero daily snap jitter!)
  useEffect(() => {
    const prevYield = prevFollowYieldRef.current;
    prevFollowYieldRef.current = directorYieldSec;
    if (directorMode !== "follow" || !followedSeat) {
      lastChaseSeatRef.current = null;
      return;
    }
    const sc = sceneRef.current;
    if (!sc) return;
    const seatChanged = lastChaseSeatRef.current !== followedSeat;
    const yieldJustExpired = prevYield > 0 && directorYieldSec === 0;
    if ((!seatChanged && !yieldJustExpired) || directorYieldSec > 0) return;
    lastChaseSeatRef.current = followedSeat;

    const anchor = sc.getSeatAnchor?.(followedSeat);
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (anchor && sc.directShot) {
      void sc.directShot({
        target: [anchor.pos[0], Math.max(4, anchor.pos[1] + 3), anchor.pos[2]],
        distance: Math.max(62, Math.min(92, anchor.radius * 3.8)),
        yawDeg: 34,
        pitchDeg: 30,
        durationMs: reduced ? 400 : 1200,
        ease: reduced ? "cut" : "glide",
        orbitDegPerSec: reduced ? 0 : 2.2,
      });
    } else {
      sc.focusSeat(followedSeat);
    }
  }, [directorMode, followedSeat, directorYieldSec]);

  // Follow Agent Live POV · Part B: Per-day single-shot 2s policy-fire pulse along roads (§4c)
  useEffect(() => {
    if (directorMode !== "follow" || !followedSeat || !frame) return;
    const sc = sceneRef.current;
    if (!sc) return;
    const followedAgentObj = frame.agents.find((a) => a.seat === followedSeat);
    const hadPolicyFiringToday = Boolean(followedAgentObj?.policies.some((p) => p.firedToday > 0));
    if (hadPolicyFiringToday) {
      const reduced =
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      sc.triggerPolicyFirePulse?.({ fromSeat: followedSeat }, { durationMs: 2000, reducedMotion: reduced });
    }
  }, [directorMode, followedSeat, frame?.day, frame]);

  const focusChronicleFeedItem = useCallback((ev: ChronicleEventItem | null | undefined, idx?: number) => {
    if (!ev) return false;
    if (typeof idx === "number") autoChronicleIndexRef.current = idx;
    setActiveAutoChronicleId(ev.id);
    return Boolean(
      sceneRef.current?.focusChronicleEvent?.({
        label: ev.siteLabel ?? ev.headline,
        role: ev.buildingKind ?? null,
        monumentKey: ev.buildingKind ?? null,
        seat: ev.seat ?? null,
        category: ev.category,
        worldPos: ev.worldPos ?? null,
      }),
    );
  }, []);

  advanceAutoChronicleRef.current = () => {
    if (!autoCameraRef.current) return;
    const list = visibleChronicleEventsRef.current;
    if (list.length === 0) return;
    const nextIdx = (autoChronicleIndexRef.current + 1) % list.length;
    focusChronicleFeedItem(list[nextIdx], nextIdx);
  };

  const setModeClean = useCallback((mode: DirectorMode, seat: string | null = null) => {
    const res = stepDirector(directorStateRef.current, { type: "set_mode", mode, followSeat: seat }, Date.now());
    directorStateRef.current = res.state;
    setDirectorMode(res.state.mode);
    setDirectorYieldSec(0);
    setFollowedSeat(res.state.followSeat);
    setFollowAgentCam(res.state.mode === "follow");
    const wantAuto = res.state.mode === "director";
    autoCameraRef.current = wantAuto;
    setAutoCamera(wantAuto);
    const hasFeed = visibleChronicleEventsRef.current.length > 0;
    sceneRef.current?.setAutoCamera?.(wantAuto, { feedDriven: wantAuto && hasFeed });
    if (!wantAuto) {
      setActiveAutoChronicleId(null);
    } else if (hasFeed) {
      autoChronicleIndexRef.current = 0;
      focusChronicleFeedItem(visibleChronicleEventsRef.current[0], 0);
    }
  }, [focusChronicleFeedItem]);

  const handleToggleAutoCamera = useCallback((enabled: boolean) => {
    const next = Boolean(enabled);
    if (next) {
      stopWelcomeTour();
      setActiveCameraPreset(null);
      setModeClean("director");
      soundscape.playUiTick();
    } else {
      setModeClean("free");
    }
  }, [stopWelcomeTour, setModeClean]);

  const restoredEntry = useRef(entry.screen === "watch");
  useEffect(() => {
    if (restoredEntry.current || !doorReady || !frame || outsideExplore) return;
    restoredEntry.current = true;
    const seat = seatInFrame(frame, entry.follow);
    if (!seat) return;
    if (entry.inspect || entry.from) {
      patchState({ selectedSeat: seat });
      setEast({ mode: "agent", collapsed: false });
      const panel = episode.inside?.target.panel;
      if (panel === "activity" || panel === "board") setCharacterInitialTab(panel === "activity" ? "actions" : "board");
      if (panel === "board") setFocusMessageId("board:" + seat);
    } else { patchState({ selectedSeat: null }); setModeClean("follow", seat); }
  }, [doorReady, frame, outsideExplore, entry, episode.inside, patchState, setModeClean]);
  const toggleDirectorMode = useCallback(() => {
    handleToggleAutoCamera(!autoCameraRef.current);
  }, [handleToggleAutoCamera]);

  // Sync Follow-mode focus filter dynamically so ./motion stays out of main.js (Opus R1 B1)
  useEffect(() => {
    const seat = directorMode === "follow" ? followedSeat : null;
    if (!seat && !sceneRef.current) return;
    let alive = true;
    void import("./motion").then((m) => {
      if (alive) m.setFollowFocusSeat(seat);
    });
    return () => {
      alive = false;
      void import("./motion").then((m) => m.setFollowFocusSeat(null));
    };
  }, [directorMode, followedSeat]);

  const followSeatIn3D = useCallback((seat: string) => {
    if (directorMode === "follow" && followedSeat === seat) {
      setModeClean("free");
      return;
    }
    setHubSection(null);
    // Directive #125: Follow means the compact card + the 3D world, NOT the full inspector drawer!
    patchState({ selectedSeat: null, selectedBuilding: null, selectedCartId: null });
    setModeClean("follow", seat);
    soundscape.playCameraSwoop();
  }, [directorMode, followedSeat, patchState, setModeClean]);

  const toggleFollowAgent = useCallback(() => {
    if (directorMode === "follow") {
      setModeClean("free");
      return;
    }
    const f = frameRef.current;
    const targetSeat =
      stateRef.current.selectedSeat ??
      (f ? [...f.agents].sort((a, b) => b.wealth - a.wealth || a.index - b.index)[0]?.seat ?? null : null);
    if (!targetSeat) return;
    followSeatIn3D(targetSeat);
  }, [directorMode, followSeatIn3D, setModeClean]);

  useEffect(() => {
    const cancelIfTouring = (e: Event) => {
      if (!welcomeTourTimersRef.current.length) return;
      if (e.type === "keydown") {
        const ke = e as KeyboardEvent;
        const target = ke.target instanceof Element ? ke.target : null;
        if (target?.closest("input, select, textarea")) return;
      }
      if (e.type === "pointerdown") {
        const target = e.target instanceof Element ? e.target : null;
        if (target && !target.closest("canvas")) return;
      }
      stopWelcomeTour();
    };
    window.addEventListener("pointerdown", cancelIfTouring, { passive: true });
    window.addEventListener("wheel", cancelIfTouring, { passive: true });
    window.addEventListener("keydown", cancelIfTouring);
    return () => {
      window.removeEventListener("pointerdown", cancelIfTouring);
      window.removeEventListener("wheel", cancelIfTouring);
      window.removeEventListener("keydown", cancelIfTouring);
      stopWelcomeTour();
    };
  }, [stopWelcomeTour]);

  const triggerShowcaseCameraPreset = useCallback((preset: ShowcaseCameraPreset, quiet = false) => {
    if (!quiet) stopWelcomeTour();
    setSkylineActive(false);
    setActiveCameraPreset(preset);
    if (autoCameraRef.current || preset === "free_orbit") {
      setModeClean("free");
    }
    const sc = sceneRef.current;
    sc?.setCameraPreset?.(preset as Parameters<MountedObservatoryScene["setCameraPreset"]>[0]);
    if (!quiet) {
      soundscape.playCameraSwoop();
    }
  }, [stopWelcomeTour, setModeClean]);

  // Data-driven Highlight Reel replacing static startWelcomeTour (Directive #65 §4b & #106 story-arc rules)
  const startWelcomeTour = useCallback(() => {
    stopWelcomeTour();
    setScreen("explore");
    const f = frameRef.current;
    const ms = f?.milestones ?? [];
    const safeTotal = Math.max(1, f?.totalDays ?? 100);
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // Snapshot user's current position so we restore it cleanly when the reel finishes or is skipped
    reelSavedPositionRef.current = {
      day: stateRef.current.day,
      afterlifeDay: afterlifeDayRef.current,
    };
    reelActiveRef.current = true;

    interface ReelShotSpec {
      day: number;
      title: string;
      priority: number;
      focus: StoryBeat["focus"];
      act2?: boolean;
    }

    const candidates: ReelShotSpec[] = [];
    const pushUnique = (item: ReelShotSpec) => {
      if (!candidates.some((c) => c.day === item.day && c.title === item.title)) {
        candidates.push(item);
      }
    };

    const milestoneRank = (kind: string, title: string): number => {
      const k = kind.toLowerCase();
      const t = title.toLowerCase();
      if (k === "castle" || t.includes("castle") || t.includes("citadel")) return 100;
      if (k === "monument" || t.includes("monument") || t.includes("ziggurat")) return 95;
      if (t.includes("guild")) return 80;
      if (k === "rank_change" || t.includes("lead") || t.includes("overtake")) return 75;
      if (k === "wealth") return 70;
      if (k === "policy") return 55;
      return 40;
    };

    for (const m of ms) {
      if (m.day >= safeTotal) continue;
      const prio = milestoneRank(m.kind, m.title);
      if (prio < 55) continue;
      pushUnique({
        day: m.day,
        title: m.title,
        priority: prio,
        focus: m.kind === "castle" || m.kind === "monument" ? { kind: "castle", radius: 26 } : { kind: "world", radius: 54 },
      });
    }

    const beatRank = (kind: StoryBeat["kind"]): number => {
      if (kind === "castle_up") return 100;
      if (kind === "monument_done") return 95;
      if (kind === "first_guild") return 80;
      if (kind === "rank_change") return 75;
      if (kind === "wealth_cross") return 70;
      if (kind === "monument_started" || kind === "trade_boom") return 60;
      return 0;
    };

    for (const b of chronicleLog) {
      if (b.day >= safeTotal) continue;
      const prio = beatRank(b.kind);
      if (prio <= 0) continue;
      pushUnique({
        day: b.day,
        title: b.title,
        priority: prio,
        focus: b.focus,
      });
    }

    // Rank by dramatic priority, take top 4, then sort chronologically into a true rising story arc
    const topAct1 = candidates
      .sort((a, b) => b.priority - a.priority || a.day - b.day)
      .slice(0, 4)
      .sort((a, b) => a.day - b.day);

    // Always culminate on the Day-100 "the last thought" shot, then the Act II multiple if one exists
    const arc: ReelShotSpec[] = [...topAct1];
    arc.push({
      day: safeTotal,
      title: `Day ${safeTotal} · the last thought`,
      priority: 100,
      focus: { kind: "world", radius: 60 },
    });
    const validAfter = isValidAfterlifeSeries(afterlifeSeriesRef.current) ? afterlifeSeriesRef.current : null;
    if (validAfter && validAfter.lastDay > safeTotal) {
      arc.push({
        day: validAfter.lastDay,
        title: `×${validAfter.multToEnd.toFixed(1)} since the minds went quiet`,
        priority: 90,
        focus: { kind: "world", radius: 62 },
        act2: true,
      });
    }

    const stepMs = 4800;

    if (topAct1.length >= 2 || arc.length >= 3) {
      arc.forEach((item, idx) => {
        const id = window.setTimeout(() => {
          const milestone = ms.findIndex(m => m.day === item.day && m.title === item.title);
          const event = chronicleLog.find(b => b.day === item.day && b.title === item.title);
          const token = item.act2 ? "reel:machine" : item.day === safeTotal ? "reel:final"
            : event?.id ?? "milestone:" + milestone;
          setReelCaption({ id: token, day: item.day, title: item.title });
          if (item.act2) {
            setAfterlifeDay(item.day);
          } else {
            setAfterlifeDay(null);
            patchState({ day: Math.max(1, Math.min(safeTotal, item.day)), playing: false });
          }
          executeDirectorShot({
            id: `reel:${idx}:${item.day}`,
            beatId: `reel:${idx}`,
            day: item.day,
            focus: item.focus,
            durationMs: reduced ? 400 : 2000,
            ease: reduced ? "cut" : "glide",
            dwellMs: 2800,
            orbitDegPerSec: reduced ? 0 : 3.2,
            title: item.title,
            line: "",
          });
        }, idx * stepMs);
        welcomeTourTimersRef.current.push(id);
      });
      const endId = window.setTimeout(() => {
        stopWelcomeTour();
      }, arc.length * stepMs);
      welcomeTourTimersRef.current.push(endId);
      return;
    }

    // Fallback when fewer than 3 qualifying beats exist: establishing -> harbor -> citadel via directShot
    const fallbackStops: ReadonlyArray<{ title: string; focus: StoryBeat["focus"] }> = [
      { title: "Valley Overview", focus: { kind: "world", radius: 60 } },
      { title: "River & Harbor", focus: { kind: "world", pos: [-18, 6, 32], radius: 44 } },
      { title: "Citadel Piazza", focus: { kind: "castle", radius: 26 } },
    ];
    fallbackStops.forEach((stop, idx) => {
      const id = window.setTimeout(() => {
        setReelCaption({ id: `reel:fallback:${idx}`, day: f?.day ?? stateRef.current.day, title: stop.title });
        executeDirectorShot({
          id: `reel:fallback:${idx}`,
          beatId: `reel:fallback:${idx}`,
          day: f?.day ?? stateRef.current.day,
          focus: stop.focus,
          durationMs: reduced ? 400 : 2000,
          ease: reduced ? "cut" : "glide",
          dwellMs: 2800,
          orbitDegPerSec: reduced ? 0 : 3.0,
          title: stop.title,
          line: "",
        });
      }, idx * stepMs);
      welcomeTourTimersRef.current.push(id);
    });
    const endId = window.setTimeout(() => {
      stopWelcomeTour();
    }, fallbackStops.length * stepMs);
    welcomeTourTimersRef.current.push(endId);
  }, [stopWelcomeTour, chronicleLog, patchState, executeDirectorShot]);

  const focusSelectedBuilding = useCallback((b: SelectedBuilding) => {
    stopWelcomeTour();
    setModeClean("free");
    setSkylineActive(false);
    setActiveCameraPreset(null);
    const sc = sceneRef.current as (MountedObservatoryScene & {
      focusBuilding?: (worldPos: [number, number, number], radius?: number) => void;
    }) | null;
    const bExt = b as SelectedBuilding & {
      footprintHalfW?: number;
      footprintHalfD?: number;
    };
    if (b.worldPos && sc?.focusBuilding) {
      const radius = Math.max(
        bExt.footprintHalfW ?? 0,
        bExt.footprintHalfD ?? 0,
        b.kind === "castle" ? 13 : b.kind === "harbor" ? 11 : b.kind === "skyscraper" ? 9 : 5,
      );
      sc.focusBuilding(b.worldPos, radius);
    } else if (b.seat) {
      sceneRef.current?.focusSeat(b.seat);
    }
  }, [stopWelcomeTour, setModeClean]);

  const handleLocateSite = useCallback((query: {
    label?: string | null;
    monumentKey?: string | null;
    role?: string | null;
    seat?: string | null;
    fallbackPos?: readonly [number, number, number] | null;
    nearPos?: readonly [number, number, number] | null;
    radius?: number;
  }) => {
    stopWelcomeTour();
    setModeClean("free");
    setSkylineActive(false);
    setActiveCameraPreset(null);
    openFolioPage(null);
    if (!stateRef.current.selectedCartId) setLivingEntity(null);
    const sc = sceneRef.current;
    if (sc?.locateSite) {
      sc.locateSite(query);
    } else if (query.fallbackPos && sc?.focusBuilding) {
      sc.focusBuilding(query.fallbackPos, query.radius ?? 18);
    }
  }, [stopWelcomeTour, setModeClean, openFolioPage]);

  const enterPhotoMode = useCallback(() => {
    setCraftOpen(false);
    setShareOpen(false);
    setRailMenu("none");
    setInfoOpen(false);
    setHelpOpen(false);
    patchState({ cinema: true });
  }, [patchState]);

  // Keep 3D scene's optional hideHud flag synced cleanly with Photo Mode (`state.cinema`)
  useEffect(() => {
    const sc = sceneRef.current as (MountedObservatoryScene & { setHideHud?: (hidden: boolean) => void }) | null;
    sc?.setHideHud?.(state.cinema);
  }, [sceneRequested, state.cinema]);

  // Celebratory Peak-End toast + chime when scrubbing/playing across city tier level-ups on maxed showcase cities!
  useEffect(() => {
    if (!frame || (frame.sourceId !== CLASSIC_MAXED_CITY_ID && !frame.sourceId.startsWith("synthetic:max-"))) {
      prevCityTierRef.current = null;
      return;
    }
    const curTier = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(frame.cityTierLevel ?? 1)));
    const prev = prevCityTierRef.current;
    prevCityTierRef.current = { sourceId: frame.sourceId, tier: curTier };
    if (stateRef.current.levelPreviewOverride != null) return;
    if (prev && prev.sourceId === frame.sourceId && curTier > prev.tier) {
      const m = BUILDING_LEVEL_MILESTONES[curTier - 1] ?? BUILDING_LEVEL_MILESTONES[0]!;
      const cm = CART_LEVEL_MILESTONES[curTier - 1] ?? CART_LEVEL_MILESTONES[0]!;
      playSteampunkFeedback(stateRef.current.soundFeedback, curTier >= MAX_BUILDING_LEVEL ? "apex" : "level", curTier);
      showBrassToast(
        `Day ${frame.day} · Level ${curTier} Reached`,
        m.title,
        `${m.eraTag} Era · ${cm.name} (${cm.speedMult.toFixed(2)}×)`,
      );
    }
  }, [frame?.sourceId, frame?.day, frame?.cityTierLevel, showBrassToast]);

  const selectRoadAppearance = useCallback((roadId: RoadAppearanceId) => {
    const meta = ROAD_APPEARANCES.find((r) => r.id === roadId);
    patchState({ roadAppearance: roadId });
    const sc = sceneRef.current as (MountedObservatoryScene & {
      setRoadAppearance?: (r: RoadAppearanceId) => void;
    }) | null;
    sc?.setRoadAppearance?.(roadId);
    playSteampunkFeedback(stateRef.current.soundFeedback, "road");
    if (meta) showBrassToast("Road Surfacing", meta.name, meta.description, meta.accentHex);
  }, [patchState, showBrassToast]);

  const selectLevelPreview = useCallback((level: number | null) => {
    const clamped = level == null ? null : Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(level)));
    patchState({ levelPreviewOverride: clamped });
    const sc = sceneRef.current as (MountedObservatoryScene & {
      setLevelPreviewOverride?: (lvl: number | null) => void;
    }) | null;
    sc?.setLevelPreviewOverride?.(clamped);
    if (clamped == null) {
      playSteampunkFeedback(stateRef.current.soundFeedback, "road");
    } else {
      playSteampunkFeedback(stateRef.current.soundFeedback, clamped >= MAX_BUILDING_LEVEL ? "apex" : "level", clamped);
    }
  }, [patchState]);

  const launchClassicMaxedCity = useCallback(() => {
    setCorpusNotice(null);
    setFocusMessageId(null);
    setCraftOpen(false);
    setArchiveOpen(false);
    patchState({
      sourceId: CLASSIC_MAXED_CITY_ID,
      day: 100,
      playing: false,
      roadAppearance: "auto",
      levelPreviewOverride: null,
      selectedSeat: null,
      selectedPolicyId: null,
      selectedCartId: null,
      selectedBuilding: null,
    });
    const sc = sceneRef.current as (MountedObservatoryScene & {
      setRoadAppearance?: (r: RoadAppearanceId) => void;
      setLevelPreviewOverride?: (lvl: number | null) => void;
    }) | null;
    sc?.setRoadAppearance?.("auto");
    sc?.setLevelPreviewOverride?.(null);
    playSteampunkFeedback(stateRef.current.soundFeedback, "apex");
    showBrassToast(
      "Classic ERiDU L1 to L10 Showcase",
      CLASSIC_MAXED_CITY_NAME,
      "All 12 handcrafted roles at L10 · Sovereign Citadel · Brass-Rail Steam-Trams",
      "#d9a24b",
    );
  }, [patchState, showBrassToast]);

  const selectRunOption = useCallback((run: RunOption) => {
    if (isCorpusOnlyRun(run)) {
      setCorpusNotice(
        `Recorded 3D replay requires local runs/${run.name}/ · showing benchmark metrics from tracked corpus`,
      );
      return;
    }
    if (isMaxShowcaseParam(run.id) || isMaxShowcaseParam(run.name)) {
      launchClassicMaxedCity();
      return;
    }
    setCorpusNotice(null);
    setScreen("explore");
    const resolved = resolveInitialSource(runsRef.current, run.id);
    // Directive §4e: Alternate timeline switch keeps camera pose + current day (clamped) + crossfade veil + 2s title card
    const sc = sceneRef.current;
    if (sc && stateRef.current.sourceId !== resolved.sourceId) {
      try {
        const pose = sc.getCameraPose();
        if (pose.length >= 6) {
          pendingBranchPoseRef.current = { sourceId: resolved.sourceId, pose };
        }
        const snap = sc.captureDataUrl();
        if (snap) {
          setBranchVeilUrl(snap);
          if (branchVeilTimerRef.current != null) window.clearTimeout(branchVeilTimerRef.current);
          branchVeilTimerRef.current = window.setTimeout(() => {
            setBranchVeilUrl(null);
            branchVeilTimerRef.current = null;
          }, 1200);
        }
      } catch {
        /* ignore canvas capture errors */
      }
      const enriched = enrichRunOption(run);
      const d100 = enriched.finalScore > 0 ? fmtStat(enriched.finalScore) : "…";
      const multStr =
        enriched.afterlifeLastScore && enriched.finalScore > 0
          ? `×${(enriched.afterlifeLastScore / enriched.finalScore).toFixed(1)} at D${enriched.afterlifeLastDay ?? 400}`
          : `${enriched.days || 100} days recorded`;
      setBranchTitleCard({
        title: enriched.modelName || enriched.displayTitle,
        accent: enriched.labColor || "#24476e",
        stats: `${enriched.agents} agents · D100 ${d100} · ${multStr}`,
      });
      if (branchCardTimerRef.current != null) window.clearTimeout(branchCardTimerRef.current);
      branchCardTimerRef.current = window.setTimeout(() => {
        setBranchTitleCard(null);
        branchCardTimerRef.current = null;
      }, 2100);
      soundscape.playBranchSwitch();
    }
    const maxNewDay = Math.max(1, run.days || resolved.defaultDay || 100);
    const keptDay =
      sc && stateRef.current.sourceId !== "auto" && stateRef.current.sourceId !== resolved.sourceId
        ? Math.max(1, Math.min(maxNewDay, stateRef.current.day))
        : resolved.defaultDay;
    setFocusMessageId(null);
    patchState({
      sourceId: resolved.sourceId,
      day: keptDay,
      selectedSeat: null,
      selectedPolicyId: null,
      selectedCartId: null,
      selectedBuilding: null,
    });
  }, [patchState, launchClassicMaxedCity]);

  const cycleSiblingBranch = useCallback((dir: 1 | -1) => {
    const enriched = runsRef.current.map(enrichRunOption);
    const next = findSiblingBranch(enriched, stateRef.current.sourceId, dir);
    if (next) selectRunOption(next);
  }, [selectRunOption]);

  const handleScrubbingChange = useCallback((active: boolean) => {
    setIsScrubbing(active);
    if (!active) {
      if (previewRafRef.current != null) {
        cancelAnimationFrame(previewRafRef.current);
        previewRafRef.current = null;
      }
      const pending = pendingPreviewFrameRef.current;
      pendingPreviewFrameRef.current = null;
      lastAct1AdvanceTsRef.current = performance.now();
      const targetFrame = pending ?? frameRef.current;
      if (targetFrame && sceneRef.current) {
        (sceneRef.current as MountedObservatoryScene & {
          setFrame: (frame: ResearchDayFrame, opts?: { mode?: "preview" | "commit" }) => void;
        }).setFrame(targetFrame, { mode: "commit" });
      }
    }
  }, []);

  // Unified Play/Pause toggle (used by BOTH bottom dock orb AND Spacebar):
  // rewinds cleanly to Day 1 (or Act II start) when pressing Play at the end of a run, and disables live-frontier snap when playing!
  const togglePlayback = useCallback(() => {
    if (loadErrorRef.current || !frameRef.current) return;
    if (stateRef.current.playing) {
      patchState({ playing: false });
      return;
    }
    const curFrame = frameRef.current;
    const safeTotal = Math.max(1, curFrame.totalDays ?? stateRef.current.day);
    const curSeries = afterlifeSeriesRef.current;
    const validAfter = isValidAfterlifeSeries(curSeries) ? curSeries : null;
    const loadStatus = afterlifeLoadStatusRef.current;
    const afterlifeRejected = Boolean(curSeries && !validAfter) || loadStatus === "error" || loadStatus === "missing";
    const catalogAfterMax = runsRef.current.find((r) => r.id === stateRef.current.sourceId)?.afterlifeLastDay ?? 0;
    const maxAfter = validAfter ? validAfter.lastDay : (afterlifeRejected ? 0 : catalogAfterMax);
    const hasAfter = !afterlifeRejected && maxAfter > safeTotal;

    lastAct1AdvanceTsRef.current = performance.now();
    if (afterlifeDayRef.current != null) {
      if (afterlifeRejected) return;
      if (maxAfter > safeTotal && afterlifeDayRef.current >= maxAfter) {
        setAfterlifeDay(safeTotal + 1);
        setEndOfRun(false);
        patchState({ playing: true });
        return;
      }
      setEndOfRun(false);
      patchState({ playing: true });
      return;
    }

    setFollowingLive(false);
    if (stateRef.current.day >= safeTotal) {
      if (hasAfter) {
        setAfterlifeDay(safeTotal + 1);
        setEndOfRun(false);
        patchState({ day: safeTotal, playing: true });
      } else {
        setEndOfRun(false);
        patchState({ day: 1, playing: true });
      }
      return;
    }
    setEndOfRun(false);
    patchState({ playing: true });
  }, [patchState]);

  // Cities: Skylines + Observatory keyboard shortcuts (modal-safe: disables background hotkeys while any dialog is open!)
  useEffect(() => {
    const anyModalOpen = archiveOpen || scoresOpen || achievementsOpen || infoOpen || shareOpen;
    const onKey = (e: KeyboardEvent) => {
      if (isArriving()) return;
      if (lastThoughtActiveRef.current) {
        if (e.key === "Escape" || e.key === " " || e.key === "Enter") {
          e.preventDefault();
          finishLastThoughtCeremony(true);
        }
        return;
      }
      if (e.key === "Escape") {
        if (document.querySelector(".obs-cluster-picker")) return;
        // 1. Modals
        if (archiveOpen) { e.preventDefault(); setArchiveOpen(false); return; }
        if (scoresOpen) { e.preventDefault(); setScoresOpen(false); return; }
        if (achievementsOpen) { e.preventDefault(); setAchievementsOpen(false); return; }
        if (infoOpen) { e.preventDefault(); setInfoOpen(false); return; }
        if (helpOpen) { e.preventDefault(); setHelpOpen(false); return; }
        if (shareOpen) { e.preventDefault(); setShareOpen(false); return; }
        if (craftOpen) { e.preventDefault(); setCraftOpen(false); return; }
        if (runStudioOpen) { e.preventDefault(); setRunStudioOpen(false); return; }
        if (screen === "watch" && episode.active) return;
        if (screen === "explore" && explorerMode !== "world") return;
        if (outsideExplore) { e.preventDefault(); navigate("explore"); return; }
        if (chronicleLogOpen) { e.preventDefault(); setChronicleLogOpen(false); return; }
        if (storyActive) { e.preventDefault(); setStoryActive(false); return; }
        if (hubSection !== null) { e.preventDefault(); setHubSection(null); return; }
        if (e.defaultPrevented) return;
        // 2. West popovers
        if (dockOpen) { e.preventDefault(); setDockOpen(false); return; }
        if (railMenu !== "none") { e.preventDefault(); setRailMenu("none"); return; }
        if (seatDirectoryOpen) { e.preventDefault(); setSeatDirectoryOpen(false); return; }
        if (leftDrawer !== "none") { e.preventDefault(); setLeftDrawer("none"); return; }
        if (directorMode === "follow") { e.preventDefault(); setModeClean("free"); return; }
        // 3. Highlighted / selected message
        if (selectedMessageId !== null || highlightedMessageId !== null) {
          e.preventDefault();
          setSelectedMessageId(null);
          setHighlightedMessageId(null);
          return;
        }
        // 4. Selection (cinema / policy / agent / building / cart / study / vessel / camera)
        if (stateRef.current.cinema) {
          e.preventDefault();
          patchState({ cinema: false });
          return;
        }
        if (stateRef.current.selectedPolicyId) {
          e.preventDefault();
          patchState({ selectedPolicyId: null });
          return;
        }
        if (
          stateRef.current.selectedSeat ||
          stateRef.current.selectedCartId ||
          stateRef.current.selectedBuilding ||
          livingEntityRef.current ||
          vessel ||
          studyOpen ||
          cameraMenu
        ) {
          e.preventDefault();
          setVessel(null);
          setLivingEntity(null);
          setStudyOpen(false);
          setCameraMenu(false);
          setFocusMessageId(null);
          setEast(stateRef.current.view === "agents" ? { mode: "all", collapsed: true } : { mode: null, collapsed: false });
          patchState({ selectedSeat: null, selectedPolicyId: null, selectedCartId: null, selectedBuilding: null });
          return;
        }
        // 5. Expanded All agents (collapses to tab · never leaves Agents lens)
        if (stateRef.current.view === "agents" && eastRef.current.mode === "all" && !eastRef.current.collapsed) {
          e.preventDefault();
          setEast({ mode: "all", collapsed: true });
          return;
        }
        // 6. Curtain (never changes lens)
        if (stateRef.current.splitCompare) {
          e.preventDefault();
          const sc = sceneRef.current as (MountedObservatoryScene & {
            setCurtainSplit?: (enabled: boolean, xRatio01: number, rightViewSpec?: InfoView) => void;
          }) | null;
          sc?.setCurtainSplit?.(false, 0.5);
          patchState({ splitCompare: false });
          return;
        }
        return;
      }
      if (!anyModalOpen && screen !== "watch" && e.key.toLowerCase() === "m" && !e.repeat && !e.ctrlKey && !e.altKey &&
          !e.metaKey && !(e.target instanceof Element && e.target.closest("input,textarea,select,[contenteditable=true]"))) {
        e.preventDefault(); handleToggleAudio(); return;
      }
      if (e.key === "?" && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && !(e.target instanceof Element && e.target.closest("input,textarea,select,[contenteditable=true]"))) { e.preventDefault(); setHelpOpen(v => !v); return; }
      const rawTarget = e.target instanceof Element ? e.target : document.body;
      const inEditable = Boolean(rawTarget.closest("input, select, textarea, [contenteditable=true]"));
      // Plain H hides/restores UI chrome in BOTH Explore and Studio (matching "Press H to restore UI").
      if (!anyModalOpen && !inEditable && screen !== "watch" && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && e.key.toLowerCase() === "h") {
        e.preventDefault();
        setState((prev) => ({ ...prev, cinema: !prev.cinema }));
        return;
      }
      // Tab restores UI cleanly from Clean Frame / Photo Mode in both Explore and Studio.
      if (e.key === "Tab" && stateRef.current.cinema) {
        e.preventDefault();
        setState((prev) => ({ ...prev, cinema: false }));
        return;
      }
      // Space plays/pauses live city growth in Studio as well as Explore.
      if (!anyModalOpen && !inEditable && screen === "studio" && e.key === " " && !rawTarget.closest("button")) {
        e.preventDefault();
        togglePlayback();
        return;
      }
      if (anyModalOpen || outsideExplore || seatDirectoryOpen) return;
      if (e.defaultPrevented) return;
      const target = e.target instanceof Element ? e.target : document.body;
      if (target.closest("input, select, textarea")) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const onInteractiveControl = Boolean(target.closest("[role='slider'], [role='separator']"));
      const k = e.key.toLowerCase();
      if (k === "1") selectLens("city");
      else if (k === "2") selectLens("agents");
      else if (k === "3") selectLens("policies");
      else if (k === "4") selectLens("signals");
      else if (k === "5") selectLens("trade");
      else if (k === "6") selectLens("awake");
      else if (k === "7") selectLens("score");
      else if (k === "8") selectLens("custom");
      else if (k === "z") triggerZoom("street");
      else if (k === "x") triggerZoom("district");
      else if (k === "c") triggerZoom("macro");
      else if (k === "v" && !e.repeat) {
        toggleSplitCompare();
      }
      else if (e.shiftKey && k === "l" && !e.repeat) {
        e.preventDefault();
        toggleFilterEnabled(!legendFilter.filterEnabled);
      }
      else if (k === "l" && !e.repeat) {
        e.preventDefault();
        setLegendFilter((prev) => {
          if (prev.legendOpen) return closeLegendKeepFilter(prev);
          if (prev.activeView === "city") return selectLensWithLegend(prev, prev.lastNonCityView);
          return { ...prev, legendOpen: true };
        });
      }
      else if (e.shiftKey && k === "n" && !e.repeat) {
        e.preventDefault();
        setRunStudioOpen((open) => !open);
      }
      else if (k === "n") setState((prev) => ({ ...prev, showLabels: !prev.showLabels }));

      else if (k === "r" && !e.repeat) {
        setScreen("explore");
        setCatalogRequested(true);
        setArchiveOpen(true);
        setScoresOpen(false);
        setInfoOpen(false);
      }
      else if (e.key === "[" && !e.repeat) {
        e.preventDefault();
        cycleSiblingBranch(-1);
      }
      else if (e.key === "]" && !e.repeat) {
        e.preventDefault();
        cycleSiblingBranch(1);
      }
      else if (e.shiftKey && k === "d" && !e.repeat) {
        e.preventDefault();
        toggleDirectorMode();
      }
      else if (k === "t" && !e.repeat) {
        e.preventDefault();
        if (reelCaption) stopWelcomeTour();
        else startWelcomeTour();
      }
      else if (k === "f" && !e.repeat) {
        e.preventDefault();
        toggleFollowAgent();
      }
      else if (e.shiftKey && k === "i" && !e.repeat) {
        setInfoOpen((v) => !v);
        setScoresOpen(false);
        setArchiveOpen(false);
      }
      else if (k === "i" && !e.repeat) {
        e.preventDefault();
        triggerShowcaseCameraPreset("isometric");
      }
      else if (e.shiftKey && k === "e" && !e.repeat) {
        setScoresOpen(true);
        setScoresTab("overview");
        setArchiveOpen(false);
        setInfoOpen(false);
      }
      else if (e.key === "/") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
      else if (e.shiftKey && k === "h" && !e.repeat) {
        e.preventDefault();
        setChronicleLogOpen((v) => !v);
      }
      else if (e.key === "Tab" && stateRef.current.cinema) {
        // Tab cleanly restores HUD from Clean HUD for keyboard-first accessibility!
        e.preventDefault();
        setState((prev) => ({ ...prev, cinema: false }));
      }
      else if (e.key === "ArrowRight") {
        if (onInteractiveControl) return;
        e.preventDefault();
        if (loadErrorRef.current || !frameRef.current) return;
        const total = Math.max(1, frameRef.current.totalDays ?? stateRef.current.day);
        const curRun = runsRef.current.find((r) => r.id === stateRef.current.sourceId);
        const liveAfter = frameRef.current.afterlife ?? null;
        const canStepAct2 = !liveAfter || isValidAfterlifeSeries(liveAfter);
        const maxA = canStepAct2 ? (liveAfter?.lastDay ?? curRun?.afterlifeLastDay ?? total) : total;
        if (afterlifeDayRef.current != null) {
          if (canStepAct2 && afterlifeDayRef.current < maxA) setAfterlifeDay(afterlifeDayRef.current + 1);
        } else if (stateRef.current.day >= total && canStepAct2 && maxA > total) {
          setAfterlifeDay(total + 1);
          patchState({ day: total, playing: false, selectedSeat: null, selectedPolicyId: null, selectedBuilding: null, selectedCartId: null });
        } else {
          patchState({ day: Math.min(total, stateRef.current.day + 1), playing: false });
        }
      }
      else if (e.key === "ArrowLeft") {
        if (onInteractiveControl) return;
        e.preventDefault();
        if (loadErrorRef.current || !frameRef.current) return;
        const total = Math.max(1, frameRef.current.totalDays ?? stateRef.current.day);
        if (afterlifeDayRef.current != null) {
          if (afterlifeDayRef.current <= total + 1) setAfterlifeDay(null);
          else setAfterlifeDay(afterlifeDayRef.current - 1);
        } else {
          setFollowingLive(false);
          patchState({ day: Math.max(1, stateRef.current.day - 1), playing: false });
        }
      }
      else if (e.key === "Home") {
        if (onInteractiveControl) return;
        if (loadErrorRef.current || !frameRef.current) return;
        e.preventDefault();
        setAfterlifeDay(null);
        setFollowingLive(false);
        patchState({ day: 1, playing: false });
      }
      else if (e.key === "End") {
        if (onInteractiveControl) return;
        if (loadErrorRef.current || !frameRef.current) return;
        e.preventDefault();
        const total = Math.max(1, frameRef.current.totalDays ?? stateRef.current.day);
        setAfterlifeDay(null);
        patchState({ day: total, playing: false });
      }
      else if (e.key === " " && !target.closest("button")) {
        e.preventDefault();
        togglePlayback();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [
    patchState,
    togglePlayback,
    triggerZoom,
    archiveOpen,
    scoresOpen,
    infoOpen,
    helpOpen,
    runStudioOpen,
    shareOpen,
    craftOpen,
    leftDrawer,
    hubSection,
    railMenu,
    dockOpen,
    seatDirectoryOpen,
    selectedMessageId,
    highlightedMessageId,
    vessel,
    studyOpen,
    cameraMenu,
    toggleSplitCompare,
    toggleHubSection,
    outsideExplore, screen, episode.active,
    chronicleLogOpen,
    directorMode,
    reelCaption,
    runOpeningFlight,
    finishLastThoughtCeremony,
    setModeClean,
    cycleSiblingBranch,
    toggleDirectorMode,
    handleToggleAudio,
    stopWelcomeTour,
    startWelcomeTour,
    toggleFollowAgent,
    triggerShowcaseCameraPreset,
  ]);

  const selectedAgent = useMemo(
    () => (state.selectedSeat && frame ? frame.agents.find((a) => a.seat === state.selectedSeat) ?? null : null),
    [state.selectedSeat, frame],
  );
  const selectedCartResolved = useMemo(() => {
    if (!state.selectedCartId) return null;
    let inFlight = false;
    if (selectedCartSnap && selectedCartSnap.cart.id === state.selectedCartId) {
      const activeList = window.__ERIDU_PROTO__?.getActiveCarts?.();
      if (activeList) {
        inFlight = activeList.some((c) => {
          const item = c as { id?: string; dispatchId?: string; daySpawned: number; fromSeat: string; toSeat: string; good: string };
          const activeId = item.id ?? item.dispatchId;
          if (activeId) return activeId === selectedCartSnap.cart.id;
          return item.daySpawned === selectedCartSnap.dayCaptured
            && item.fromSeat === selectedCartSnap.cart.fromSeat
            && item.toSeat === selectedCartSnap.cart.toSeat
            && item.good === selectedCartSnap.cart.good;
        });
      }
    }
    return resolveSelectedCartState(state.selectedCartId, frame, selectedCartSnap, inFlight);
  }, [state.selectedCartId, frame, selectedCartSnap, telemetry?.activeCarts, telemetry?.giftRiderCount]);
  const rightInspectorKind: "none" | "cart" | "building" | "agent" = selectedCartResolved || vessel
    ? "cart"
    : state.selectedBuilding && frame
      ? "building"
      : selectedAgent
        ? "agent"
        : "none";
  const activeCartFilter: CartFilterMode = state.cartFilter ?? "all";
  const splitRatio = clampSplitRatio(state.splitRatio ?? 0.5);
  const splitPct = (splitRatio * 100).toFixed(2);
  const railWidth = 44;
  const railLeftOffset = 68;
  const activeRunEnriched = useMemo(() => {
    const match = runs.find((r) => r.id === state.sourceId);
    if (match) return enrichRunOption(match);
    if (frame) {
      return enrichRunOption({
        id: frame.sourceId,
        name: frame.runName,
        kind: frame.isSynthetic ? "synthetic" : "real",
        agents: frame.agentCount,
        days: frame.totalDays,
        status: "complete",
        modelId: frame.modelId,
        modelName: frame.modelName,
        labId: frame.labId,
        labName: frame.labName,
        labLogo: frame.labLogo,
        labColor: frame.labColor,
        displayTitle: frame.displayTitle,
        scenario: frame.scenario,
        seed: frame.seed,
        finalScore: resolveAuthoritativeDay100Score(undefined, frame.day, frame.totalDays, frame.score, timeline),
      });
    }
    return null;
  }, [runs, state.sourceId, frame, timeline]);

  // Anchor 3D Score Bars to the active run's Act I Day 100 scale so towers start at building level on Day 1 and ONLY rise monotonically!
  useEffect(() => {
    const scale = activeRunEnriched?.finalScore ?? 0;
    if (scale > 0) sceneRef.current?.setRunScaleScore(scale);
  }, [activeRunEnriched?.id, activeRunEnriched?.finalScore]);

  // ── Cycle 5/6 Coupled Live Simulation Studio, Runner Bridge & Incremental Live Streaming ──
  const existingRunNames = useMemo(() => runs.map((r) => r.name), [runs]);
  const studioInitialConfig = useMemo(
    () => (activeRunEnriched ? { baselineRunName: activeRunEnriched.name } : undefined),
    [activeRunEnriched?.name],
  );
  const activeCityTemplate = useMemo<ActiveCityForkTemplate | null>(() => {
    if (!activeRunEnriched || activeRunEnriched.kind === "synthetic") return null;
    const rawName = activeRunEnriched.name;
    const rawModel = activeRunEnriched.rawModel ?? activeRunEnriched.modelId;
    const isSandbox = /^sandbox-/i.test(rawName) || /^mock:/i.test(rawModel ?? "");
    const isCoopPrompt = !isSandbox && /coop|contrib|prompt/i.test(`${rawName} ${activeRunEnriched.scenario ?? ""}`);
    const daysCandidate = Math.max(5, Math.min(100, activeRunEnriched.days || frame?.totalDays || 100));
    return {
      runName: rawName,
      displayTitle: activeRunEnriched.displayTitle || activeRunEnriched.modelName || rawName,
      modelId: rawModel,
      seats: activeRunEnriched.agents ?? frame?.agentCount ?? 10,
      days: daysCandidate,
      seed: activeRunEnriched.seed != null ? String(activeRunEnriched.seed) : undefined,
      isSandbox,
      isCoopPrompt,
    };
  }, [
    activeRunEnriched?.kind,
    activeRunEnriched?.name,
    activeRunEnriched?.displayTitle,
    activeRunEnriched?.modelName,
    activeRunEnriched?.rawModel,
    activeRunEnriched?.modelId,
    activeRunEnriched?.agents,
    activeRunEnriched?.days,
    activeRunEnriched?.seed,
    activeRunEnriched?.scenario,
    frame?.agentCount,
    frame?.totalDays,
  ]);

  const liveCatalogRuns = useMemo<LiveCatalogRunSummary[]>(() => {
    const out: LiveCatalogRunSummary[] = [];
    for (const r of runs) {
      const meta = getLiveRunMeta(r);
      if (!meta.isLive) continue;
      out.push({
        id: r.id,
        name: r.name,
        modelName: r.modelName,
        agents: r.agents,
        days: meta.target,
        status: r.status,
        finalScore: r.finalScore,
        committedDays: meta.committed,
        live: true,
      });
    }
    return out;
  }, [runs]);

  const activeLiveJobCount = useMemo(
    () => runnerJobs.filter((j) => j.status === "starting" || j.status === "running" || j.status === "exporting").length,
    [runnerJobs],
  );

  const activeLiveCount = useMemo(() => {
    const jobNames = new Set(runnerJobs.map((j) => j.runId.toLowerCase()));
    const extCount = liveCatalogRuns.filter((r) => !jobNames.has(r.name.toLowerCase())).length;
    return activeLiveJobCount + extCount;
  }, [runnerJobs, liveCatalogRuns, activeLiveJobCount]);

  const activeLiveStatus = useMemo(() => {
    const matchedRun = runs.find((r) => r.id === state.sourceId);
    const catalogMeta = getLiveRunMeta(matchedRun);
    const matchedJob = runnerJobs.find(
      (j) =>
        j.runId.toLowerCase() === (matchedRun?.name ?? "").toLowerCase() ||
        state.sourceId.includes(`runs/${j.runId}/`),
    );
    const jobActive = Boolean(
      matchedJob && (matchedJob.status === "starting" || matchedJob.status === "running" || matchedJob.status === "exporting"),
    );
    const ov = liveOverride && liveOverride.sourceId === state.sourceId ? liveOverride : null;
    const isLiveRun = ov ? ov.live : (catalogMeta.isLive || jobActive || /(?:^|\/)live\/?$/i.test(state.sourceId));
    const committedDays = Math.max(
      1,
      ov?.committedDays ?? 0,
      matchedJob?.committedDays ?? 0,
      catalogMeta.isLive ? catalogMeta.committed : 0,
      frame?.totalDays ?? 1,
    );
    // Bug A: Prioritize authoritative target horizon (manifest override -> active runner job -> catalog target -> frame total)
    // and NEVER let a fallback 100 override a shorter run (e.g. a 20-day sandbox).
    const explicitRunTarget = (matchedRun as (RunOption & { targetDays?: number }) | undefined)?.targetDays;
    const authoritativeTarget =
      (ov && ov.targetDays > 0 ? ov.targetDays : null) ??
      (matchedJob && matchedJob.days > 0 ? matchedJob.days : null) ??
      (typeof explicitRunTarget === "number" && explicitRunTarget > 0 ? explicitRunTarget : null) ??
      (catalogMeta.isLive ? catalogMeta.target : null) ??
      frame?.totalDays ??
      committedDays;
    const targetDays = Math.max(committedDays, authoritativeTarget);
    return { isLiveRun, committedDays, targetDays };
  }, [runs, state.sourceId, runnerJobs, liveOverride, frame?.totalDays]);

  // Safe area insets are published by the unified `publishSafeArea` effect above (§6.3).

  // Smoothly track selected agent in 3D when Follow Cam is enabled in AgentInspectorDrawer
  useEffect(() => {
    if (!followAgentCam || !state.selectedSeat || !frame) return;
    sceneRef.current?.focusSeat(state.selectedSeat);
  }, [followAgentCam, state.selectedSeat, frame?.day]);

  // Reset per-source live override when switching runs
  useEffect(() => {
    setLiveOverride(null);
    setFollowingLive(true);
  }, [state.sourceId]);

  // Probe local runner bridge capabilities lazily ONLY when runner/live-game UX is active (never on direct static worlds or guided Research!).
  useEffect(() => {
    if (
      screen === "explore" &&
      !runStudioOpen &&
      !liveDockOpen &&
      (explorerMode === "research" || (explorerMode === "world" && resolveFastEntry(location.search)))
    ) {
      return;
    }
    let alive = true;
    const probe = () => {
      if (!alive) return;
      void fetch(resolvePublicUrl("/api/capabilities"), { cache: "no-store" })
        .then(async (resp) => {
          if (!resp.ok) return null;
          return (await resp.json()) as { liveApi?: boolean; activeGameId?: string | null };
        })
        .then((liveCaps) => {
          if (!alive || !liveCaps) return;
          if (liveCaps.liveApi && typeof liveCaps.activeGameId === "string" && liveCaps.activeGameId) {
            setDetectedLiveGameId(liveCaps.activeGameId);
          }
        })
        .catch(() => {
          /* static hosting without eridu_live server */
        });
    };
    const timer = window.setTimeout(probe, 600);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [screen, explorerMode, runStudioOpen, liveDockOpen]);

  const handleWatchLiveRun = useCallback(
    (runNameOrId: string) => {
      const needle = runNameOrId.trim().toLowerCase();
      if (!needle) return;
      const list = runsRef.current;
      const matched =
        list.find((r) => r.id.toLowerCase() === needle) ??
        list.find((r) => r.name.toLowerCase() === needle && getLiveRunMeta(r).isLive) ??
        list.find((r) => r.name.toLowerCase() === needle);
      const targetSourceId = matched
        ? matched.id
        : runNameOrId.includes("/")
          ? runNameOrId
          : `runs/${runNameOrId}/live`;
      const meta = getLiveRunMeta(matched);
      const targetDay = matched ? Math.max(1, meta.isLive ? meta.committed : matched.days) : 1;

      setRunStudioOpen(false);
      setArchiveOpen(false);
      setScoresOpen(false);
      setHubSection(null);
      setCorpusNotice(null);
      setAfterlifeDay(null);
      setFollowingLive(true);
      setFocusMessageId(null);
      patchState({
        sourceId: targetSourceId,
        day: targetDay,
        playing: false,
        selectedSeat: null,
        selectedPolicyId: null,
        selectedCartId: null,
        selectedBuilding: null,
      });
    },
    [patchState],
  );

  const handleRefreshCatalog = useCallback(() => {
    void refreshRunsCatalog()
      .then((fresh) => {
        setRuns(fresh);
        setCatalogError(null);
      })
      .catch(() => {
        // Keep existing catalog intact on transient refresh errors
      });
    if (runnerCaps.localRunner) {
      void loadRunStudioModule().then((m) => m.fetchRunnerJobs()).then((jobs) => setRunnerJobs(jobs)).catch(() => {});
    }
  }, [runnerCaps.localRunner]);

  const handleJobStarted = useCallback(
    (job: RunnerJobInfo) => {
      setRunnerJobs((prev) => [job, ...prev.filter((j) => j.id !== job.id)]);
      pendingAutoWatchRunIdRef.current = job.runId;
      setFollowingLive(true);
      setRunStudioOpen(false);
      showBrassToast(
        "Live Sandbox Launched",
        job.runId,
        `${job.bot} · N=${job.seats} · ${job.days} days · auto-switching once Day 1 commits`,
        "#34d399",
      );
      handleRefreshCatalog();
    },
    [showBrassToast, handleRefreshCatalog],
  );

  const handleStopJob = useCallback(async (jobId: string) => {
    const mod = await loadRunStudioModule();
    const res = await mod.stopRunnerJob(jobId);
    if (res.ok && res.job) {
      setRunnerJobs((prev) => prev.map((j) => (j.id === jobId ? res.job! : j)));
    } else {
      const fresh = await mod.fetchRunnerJobs();
      setRunnerJobs(fresh);
    }
  }, []);

  const handleOpenFinalRun = useCallback(
    (runId: string, openAct2 = false) => {
      const cleanId = runId.trim();
      if (!cleanId) return;
      clearAfterlifeCache(cleanId);
      const exportId = cleanId.includes("/") ? cleanId.replace(/\/live\/?$/i, "/export") : `runs/${cleanId}/export`;
      setRunStudioOpen(false);
      setArchiveOpen(false);
      setScoresOpen(false);
      setHubSection(null);
      setCorpusNotice(null);
      setFollowingLive(false);
      setLiveOverride(null);
      setFocusMessageId(null);

      void refreshRunsCatalog()
        .then((fresh) => {
          setRuns(fresh);
          setCatalogError(null);
          const matched = fresh.find(
            (r) => r.id.toLowerCase() === exportId.toLowerCase() || r.name.toLowerCase() === cleanId.toLowerCase(),
          );
          const targetDay = matched ? Math.max(1, matched.days) : Math.max(1, frameRef.current?.totalDays ?? 100);
          patchState({
            sourceId: matched?.id ?? exportId,
            day: targetDay,
            playing: false,
            selectedSeat: null,
            selectedPolicyId: null,
            selectedCartId: null,
            selectedBuilding: null,
          });
          setAfterlifeRetryNonce((n) => n + 1);
          if (openAct2) {
            void loadRunAfterlifeResult(matched?.name ?? cleanId).then((res) => {
              if (res.status === "ok" && res.series && res.series.lastDay > targetDay) {
                setAfterlifeDay(res.series.lastDay);
              }
            });
          } else {
            setAfterlifeDay(null);
          }
        })
        .catch(() => {
          patchState({ sourceId: exportId, playing: false });
          setAfterlifeRetryNonce((n) => n + 1);
        });
    },
    [patchState],
  );

  const handleTriggerAfterlife = useCallback(async () => {
    const runName = activeRunEnriched?.name;
    if (!runName || !runnerCaps.localRunner) return;
    const mod = await loadRunStudioModule();
    const res = await mod.startAfterlifeJob(runName, 400);
    if (!res.ok) {
      showBrassToast("Autonomous era unavailable", runName, res.error, "#f87171");
      return;
    }
    setRunnerJobs((prev) => [res.job, ...prev.filter((j) => j.id !== res.job.id)]);
    pendingAfterlifeRunRef.current = runName;
    showBrassToast(
      "Running on code alone",
      runName,
      "Continuing the city to Day 400 on written programs alone",
      "#34d399",
    );
    handleRefreshCatalog();
  }, [activeRunEnriched?.name, runnerCaps.localRunner, showBrassToast, handleRefreshCatalog]);

  const handleToggleFollowLive = useCallback(() => {
    setFollowingLive((prev) => {
      const next = !prev;
      if (next) {
        setAfterlifeDay(null);
        patchState({ day: activeLiveStatus.committedDays, playing: false });
      }
      return next;
    });
  }, [activeLiveStatus.committedDays, patchState]);

  // Lightweight catalog & jobs poller (3.5s) · active ONLY while jobs/live runs exist or Studio/Browse is open
  const shouldPollCatalog =
    screen !== "tutorial" && screen !== "research" && (
    activeLiveJobCount > 0 ||
    liveCatalogRuns.length > 0 ||
    runStudioOpen ||
    archiveOpen ||
    pendingAutoWatchRunIdRef.current !== null ||
    pendingAfterlifeRunRef.current !== null);

  useEffect(() => {
    if (!shouldPollCatalog) return;
    let alive = true;
    const poll = async () => {
      let latestJobs: RunnerJobInfo[] | null = null;
      if (runnerCaps.localRunner) {
        const mod = await loadRunStudioModule();
        latestJobs = await mod.fetchRunnerJobs();
        if (!alive) return;
        setRunnerJobs((prev) => {
          if (
            prev.length === latestJobs!.length &&
            prev.every((p, i) => {
              const q = latestJobs![i]!;
              return (
                p.id === q.id &&
                p.status === q.status &&
                p.committedDays === q.committedDays &&
                p.updatedAt === q.updatedAt &&
                p.logs.length === q.logs.length &&
                p.error === q.error
              );
            })
          ) {
            return prev;
          }
          return latestJobs!;
        });
      }
      try {
        const freshRuns = await refreshRunsCatalog();
        if (!alive) return;
        if (runsCatalogSignature(freshRuns) !== runsCatalogSignature(runsRef.current)) {
          setRuns(freshRuns);
        }
        setCatalogError(null);

        const pendingRunId = pendingAutoWatchRunIdRef.current;
        if (pendingRunId) {
          const pendingJob = latestJobs?.find((j) => j.runId === pendingRunId);
          const pendingCatalog = freshRuns.find((r) => r.name.toLowerCase() === pendingRunId.toLowerCase());
          const jobReady = Boolean(pendingJob && (pendingJob.committedDays >= 1 || pendingJob.status === "complete"));
          if (jobReady || pendingCatalog) {
            pendingAutoWatchRunIdRef.current = null;
            const targetId = pendingCatalog
              ? pendingCatalog.id
              : pendingJob?.status === "complete"
                ? `runs/${pendingRunId}/export`
                : `runs/${pendingRunId}/live`;
            handleWatchLiveRun(targetId);
          } else if (pendingJob && (pendingJob.status === "failed" || pendingJob.status === "stopped")) {
            pendingAutoWatchRunIdRef.current = null;
          }
        }

        const pendingAfterlife = pendingAfterlifeRunRef.current;
        if (pendingAfterlife) {
          const aftJob = latestJobs?.find(
            (j) => j.mode === "afterlife" && j.runId.toLowerCase() === pendingAfterlife.toLowerCase(),
          );
          if (aftJob?.status === "complete") {
            pendingAfterlifeRunRef.current = null;
            clearAfterlifeCache(pendingAfterlife);
            setAfterlifeRetryNonce((n) => n + 1);
            showBrassToast(
              "Act II Ready (0 LLM Calls)",
              pendingAfterlife,
              "Autonomous machine continuation to Day 400 is now unlocked",
              "#dfad56",
            );
          } else if (aftJob && (aftJob.status === "failed" || aftJob.status === "stopped")) {
            pendingAfterlifeRunRef.current = null;
          }
        }
      } catch {
        // Never disrupt the mounted 3D scene on transient poll failure
      }
    };
    const timer = window.setInterval(() => {
      void poll();
    }, 3500);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [shouldPollCatalog, runnerCaps.localRunner, handleWatchLiveRun, showBrassToast]);

  // Active live-run incremental horizon poller (4s) · refreshes manifest + summary without clearing cached past days
  useEffect(() => {
    if (
      !activeLiveStatus.isLiveRun ||
      !state.sourceId ||
      state.sourceId === "auto" ||
      state.sourceId.startsWith("synthetic:") ||
      isCommunitySourceId(state.sourceId)
    ) {
      return;
    }
    let alive = true;
    const sourceId = state.sourceId;
    const pollLiveHorizon = async () => {
      try {
        const refreshed = await refreshLiveRunState(sourceId);
        if (!alive || !refreshed || stateRef.current.sourceId !== sourceId) return;

        // C6-LR-3: Seamless live -> export auto-promotion & instant Act II awakening!
        if (refreshed.promotedExportId && refreshed.promotedExportId !== sourceId) {
          const runNameMatch = /^runs\/([^/]+)\//i.exec(refreshed.promotedExportId);
          const promotedName = runNameMatch?.[1] ?? activeRunEnriched?.name ?? "";
          if (promotedName) clearAfterlifeCache(promotedName);
          setFollowingLive(false);
          setLiveOverride(null);
          handleRefreshCatalog();
          patchState({
            sourceId: refreshed.promotedExportId,
            day: Math.max(1, refreshed.committedDays),
            playing: false,
          });
          if (refreshed.afterlifeReady) {
            setAfterlifeRetryNonce((n) => n + 1);
            showBrassToast(
              "Simulation Complete · Act II Ready",
              promotedName || "Finalized City",
              "Promoted to final export · Day 400 autonomous machine Act II unlocked",
              "#dfad56",
            );
          }
          return;
        }

        setLiveOverride({
          sourceId,
          committedDays: refreshed.committedDays,
          targetDays: refreshed.targetDays,
          live: refreshed.live,
        });
        if (refreshed.summary.length > 0) {
          setTimeline(mapSummaryRowsToTimelinePoints(refreshed.summary));
        }
        if (refreshed.advanced) {
          if (followingLiveRef.current && afterlifeDayRef.current == null) {
            if (stateRef.current.day === refreshed.committedDays) {
              setRetryNonce((n) => n + 1);
            } else {
              patchState({ day: refreshed.committedDays, playing: false });
            }
          }
        }
        if (!refreshed.live && refreshed.status === "complete") {
          handleRefreshCatalog();
        }
      } catch {
        // Ignore transient Windows live-swap rename races; next tick retries cleanly
      }
    };
    void pollLiveHorizon();
    const timer = window.setInterval(() => {
      void pollLiveHorizon();
    }, 4000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [activeLiveStatus.isLiveRun, state.sourceId, patchState, handleRefreshCatalog, showBrassToast, activeRunEnriched?.name]);
  // Lazily load verified machine_only.json continuation for the active run with explicit ok/missing/error state.
  // Hoist `wantAfterlife` so returning Act II -> Act I (when `afterlifeLastDay` is already truthy) NEVER re-fetches a failed continuation until explicit Retry!
  const wantAfterlife = Boolean(
    screen !== "tutorial" &&
    activeRunEnriched?.kind === "real" && (activeRunEnriched.afterlifeLastDay || afterlifeDay != null),
  );
  const activeCatalogAdvertisedAfterlife = isCatalogAdvertisedContinuation(activeRunEnriched);
  const handleSharedSeriesFetched = useCallback((entries: ReadonlyArray<readonly [string, AfterlifeSeries]>) => {
    setSharedAfterlifeByRun((prev) => {
      const copy = { ...prev };
      for (const [k, v] of entries) copy[k] = v;
      return copy;
    });
    setFailedAfterlifeByRun((prev) => {
      let changed = false;
      const copy = { ...prev };
      for (const [k] of entries) {
        if (k in copy) {
          delete copy[k];
          changed = true;
        }
      }
      return changed ? copy : prev;
    });
  }, []);
  const handleSharedSeriesFailed = useCallback((entries: ReadonlyArray<readonly [string, UnavailableContinuationInfo]>) => {
    setFailedAfterlifeByRun((prev) => {
      const copy = { ...prev };
      for (const [k, info] of entries) copy[k] = info;
      return copy;
    });
    setSharedAfterlifeByRun((prev) => {
      let changed = false;
      const copy = { ...prev };
      for (const [k] of entries) {
        if (k in copy) {
          delete copy[k];
          changed = true;
        }
      }
      return changed ? copy : prev;
    });
  }, []);
  const afterlifeRunName = wantAfterlife && activeRunEnriched ? activeRunEnriched.name : null;
  // Fast-entry worlds skip `/runs.json`, so `frame.afterlifeResult` (seeded directly from `EntryPacketV1`)
  // is already verified in RAM with zero extra requests. It must stay null while a catalog run drives the
  // loader below: that loader writes `frame.afterlifeResult`, so depending on it there loops forever.
  const fastEntryAfterlife =
    !afterlifeRunName && screen !== "tutorial" && frame?.afterlifeResult?.status === "ok" && frame.afterlifeResult.series
      ? frame.afterlifeResult
      : null;
  useEffect(() => {
    const runName = afterlifeRunName;
    if (!runName) {
      if (fastEntryAfterlife?.series && frame) {
        setAfterlifeLoad(fastEntryAfterlife);
        handleSharedSeriesFetched([[frame.runName, fastEntryAfterlife.series]]);
        return;
      }
      setAfterlifeLoad({ status: "idle", series: null });
      return;
    }
    let alive = true;
    setAfterlifeLoad({ status: "loading", series: null });
    const catalogAdvertised = activeCatalogAdvertisedAfterlife;
    const expectedD100Score =
      activeRunEnriched?.finalScore && activeRunEnriched.finalScore > 0
        ? activeRunEnriched.finalScore
        : undefined;
    // R33 (Sol P1 #1): Strict protocol target `400` for E11 runs; honor community run's recorded continuation target cleanly!
    const expectedTargetDay = activeRunEnriched?.isCommunityCity
      ? (activeRunEnriched.afterlifeTargetDay ?? activeRunEnriched.afterlifeLastDay ?? 400)
      : 400;
    loadRunAfterlifeResult(runName, { expectedD100Score, expectedTargetDay })
      .then((res) => {
        if (!alive) return;
        setAfterlifeLoad(res);
        // R36 (Sol P1 #2): Persist observed HTTP 500 & catalog-advertised HTTP 404 failures across run switches; clear ONLY on `status === "ok"`!
        if (res.status === "ok" && res.series) {
          handleSharedSeriesFetched([[runName, res.series]]);
        } else if (res.status === "error") {
          handleSharedSeriesFailed([[runName, { kind: "error", message: res.error || "Continuation load failed" }]]);
        } else if (res.status === "missing" && catalogAdvertised) {
          handleSharedSeriesFailed([[runName, { kind: "missing", message: "HTTP 404 continuation missing" }]]);
        }
        if ((res.status === "error" || res.status === "missing") && afterlifeDayRef.current != null) {
          setState((prev) => (prev.playing ? { ...prev, playing: false } : prev));
        }
        setFrame((prev) => {
          if (!prev || prev.runName !== runName) return prev;
          const nextAfterlife = res.status === "ok" ? (res.series ?? undefined) : undefined;
          if (
            prev.afterlifeResult?.status === res.status &&
            prev.afterlife === nextAfterlife &&
            (res.status === "ok" || prev.afterlifeResult.error === res.error)
          ) {
            return prev;
          }
          const updated: ResearchDayFrame = {
            ...prev,
            afterlife: nextAfterlife,
            afterlifeResult: res,
          };
          sceneRef.current?.setFrame(updated);
          return updated;
        });
      })
      .catch((err) => {
        if (!alive) return;
        const msg = err instanceof Error ? err.message : String(err);
        const errRes: AfterlifeLoadResult = { status: "error", series: null, error: msg };
        setAfterlifeLoad(errRes);
        handleSharedSeriesFailed([[runName, { kind: "error", message: msg || "Continuation load failed" }]]);
        if (afterlifeDayRef.current != null) {
          setState((prev) => (prev.playing ? { ...prev, playing: false } : prev));
        }
      });
    return () => { alive = false; };
  }, [afterlifeRunName, activeRunEnriched?.kind, activeCatalogAdvertisedAfterlife, afterlifeRetryNonce, handleSharedSeriesFetched, handleSharedSeriesFailed, frame?.runName, fastEntryAfterlife]);

  const retryAfterlife = useCallback(() => {
    const runName = activeRunEnriched?.name ?? frameRef.current?.runName;
    if (runName) clearAfterlifeCache(runName);
    setAfterlifeRetryNonce((n) => n + 1);
  }, [activeRunEnriched?.name]);

  const machineDisplay = useMemo(
    () => resolveMachineDayDisplay(afterlifeLoad, effectiveAfterlifeDay, frame?.score ?? 0, activeRunEnriched?.afterlifeLastScore),
    [afterlifeLoad, effectiveAfterlifeDay, frame?.score, activeRunEnriched?.afterlifeLastScore],
  );

  const scrubAfterlifeDay = useCallback((d: number) => {
    const total = Math.max(1, frameRef.current?.totalDays ?? stateRef.current.day);
    const maxA = activeRunEnriched?.afterlifeLastDay ?? afterlifeSeries?.lastDay ?? 400;
    const clamped = Math.max(total + 1, Math.min(maxA, Math.round(d)));
    setAfterlifeDay(clamped);
    // Keep the 3D city honestly anchored at Day 100 and clear any Act I agent/building selection cleanly · preserving user play/pause state!
    patchState({ day: total, selectedSeat: null, selectedPolicyId: null, selectedBuilding: null, selectedCartId: null });
  }, [activeRunEnriched?.afterlifeLastDay, afterlifeSeries?.lastDay, patchState]);

  const validAfterlifeSeries = useMemo(
    () => (isValidAfterlifeSeries(afterlifeSeries) ? afterlifeSeries : null),
    [afterlifeSeries],
  );
  useSharedBeat(entry, frame, activeCatalogMatch ?? undefined, validAfterlifeSeries, effectiveAfterlifeDay ?? frame?.day,
    doorReady && screen === "explore" && entry.screen !== "watch", setReelCaption);
  const afterlifeInvalid = Boolean(afterlifeSeries && !validAfterlifeSeries);
  const effectiveLoadedSeriesMap = useMemo(() => {
    const map = new Map<string, AfterlifeSeries>();
    for (const [k, v] of Object.entries(sharedAfterlifeByRun)) map.set(k, v);
    const activeName = activeRunEnriched?.name ?? frame?.runName ?? null;
    if (activeName && afterlifeSeries) map.set(activeName, afterlifeSeries);
    return map;
  }, [sharedAfterlifeByRun, activeRunEnriched?.name, frame?.runName, afterlifeSeries]);
  const activeAfterlifeUnavailable: UnavailableContinuationInfo | null = useMemo(() => {
    if (afterlifeLoad.status === "error") {
      return { kind: "error", message: afterlifeLoad.error || "Continuation load failed" };
    }
    if (afterlifeLoad.status === "missing" && activeCatalogAdvertisedAfterlife) {
      return { kind: "missing", message: "HTTP 404 continuation missing" };
    }
    const activeName = activeRunEnriched?.name ?? frame?.runName ?? null;
    if (afterlifeLoad.status !== "ok" && activeName && failedAfterlifeByRun[activeName]) {
      return failedAfterlifeByRun[activeName]!;
    }
    return null;
  }, [afterlifeLoad, activeCatalogAdvertisedAfterlife, activeRunEnriched?.name, frame?.runName, failedAfterlifeByRun]);
  const effectiveFailedAfterlifeMap = useMemo(() => {
    const map = new Map<string, UnavailableContinuationInfo>();
    for (const [k, v] of Object.entries(failedAfterlifeByRun)) map.set(k, v);
    const activeName = activeRunEnriched?.name ?? frame?.runName ?? null;
    if (activeName) {
      if (activeAfterlifeUnavailable) {
        map.set(activeName, activeAfterlifeUnavailable);
      } else if (afterlifeLoad.status === "ok") {
        map.delete(activeName);
      }
    }
    return map;
  }, [failedAfterlifeByRun, activeRunEnriched?.name, frame?.runName, activeAfterlifeUnavailable, afterlifeLoad.status]);
  const protocolTargetDay =
    activeRunEnriched?.afterlifeTargetDay
    ?? validAfterlifeSeries?.targetDay
    ?? (activeRunEnriched?.isCommunityCity && activeRunEnriched.afterlifeLastDay && activeRunEnriched.afterlifeLastDay > (frame?.totalDays ?? 100)
      ? activeRunEnriched.afterlifeLastDay
      : 400);
  const showEndOfRun = endOfRun || (!!frame && frame.totalDays > 1 && state.day >= frame.totalDays);
  const hudScoreTrack = useMemo(() => {
    const pts: Array<{ day: number; score: number }> = timeline.map((p) => ({ day: p.day, score: p.score }));
    if (validAfterlifeSeries?.points.length) {
      const step = Math.max(1, Math.floor(validAfterlifeSeries.points.length / 24));
      for (let i = 0; i < validAfterlifeSeries.points.length; i += step) {
        const ap = validAfterlifeSeries.points[i]!;
        if (ap.day > (pts[pts.length - 1]?.day ?? 100)) pts.push({ day: ap.day, score: ap.score });
      }
      const lastAp = validAfterlifeSeries.points[validAfterlifeSeries.points.length - 1]!;
      if (lastAp.day > (pts[pts.length - 1]?.day ?? 100)) pts.push({ day: lastAp.day, score: lastAp.score });
    }
    return pts;
  }, [timeline, validAfterlifeSeries]);
  const hudScoreValues = useMemo(() => hudScoreTrack.map((p) => p.score), [hudScoreTrack]);
  const hudScoreCurIdx = useMemo(() => {
    const targetDay = effectiveAfterlifeDay ?? frame?.day ?? state.day;
    if (!hudScoreTrack.length) return 0;
    let best = 0, bestDiff = Infinity;
    for (let i = 0; i < hudScoreTrack.length; i++) {
      const diff = Math.abs(hudScoreTrack[i]!.day - targetDay);
      if (diff < bestDiff) { bestDiff = diff; best = i; }
    }
    return best;
  }, [hudScoreTrack, effectiveAfterlifeDay, frame?.day, state.day]);

  // 1-click guided Tour stops across recorded Act I milestones + Act II continuation
  const tourStops = useMemo(() => {
    const stops: Array<{ era: ObservatoryEra; day: number; label: string }> = [];
    for (const m of (frame?.milestones ?? []).slice(0, 6)) {
      stops.push({ era: "swarm", day: m.day, label: m.title });
    }
    const maxAct1 = frame?.totalDays ?? 100;
    if (!stops.some((s) => s.day === maxAct1)) {
      stops.push({ era: "swarm", day: maxAct1, label: `Day ${maxAct1} Swarm Peak` });
    }
    if (activeRunEnriched?.afterlifeLastDay && activeRunEnriched.afterlifeLastDay > maxAct1) {
      const mid = Math.round((maxAct1 + activeRunEnriched.afterlifeLastDay) / 2);
      stops.push({ era: "machine", day: mid, label: `Machine Day ${mid}` });
      stops.push({ era: "machine", day: activeRunEnriched.afterlifeLastDay, label: `Machine Day ${activeRunEnriched.afterlifeLastDay}` });
    }
    return stops;
  }, [frame?.milestones, frame?.totalDays, activeRunEnriched?.afterlifeLastDay]);

  const stepTour = useCallback(() => {
    if (!tourStops.length) return;
    const nextIdx = (tourIdx + 1) % tourStops.length;
    setTourIdx(nextIdx);
    const stop = tourStops[nextIdx]!;
    if (stop.era === "machine") {
      scrubAfterlifeDay(stop.day);
    } else {
      setAfterlifeDay(null);
      patchState({ day: stop.day, playing: false });
    }
  }, [tourStops, tourIdx, scrubAfterlifeDay, patchState]);

  // ── EX-2 / C3-EX-1 / C3-EX-2: Matched-scale empirical Rival Comparison Overlay, Permalink Restore & Same-Day Model Swap ──
  const pendingSwapRivalRef = useRef<string | null>(null);
  const prevRivalSourceRef = useRef<string>(state.sourceId);
  useEffect(() => {
    const prev = prevRivalSourceRef.current;
    prevRivalSourceRef.current = state.sourceId;
    if (pendingSwapRivalRef.current) {
      const nextRival = pendingSwapRivalRef.current;
      pendingSwapRivalRef.current = null;
      setSelectedRivalId(nextRival !== state.sourceId ? nextRival : null);
      return;
    }
    // Preserve URL-bootstrapped `?rival=...` while initial sourceId settles from `"auto"` to the resolved run.
    if (prev === state.sourceId || prev === "auto") return;
    setSelectedRivalId(null);
  }, [state.sourceId]);

  // C3-EX-2: Resolve `?rival=<runName|__top3_labs__>` once catalog loads.
  useEffect(() => {
    const raw = pendingUrlRivalRef.current;
    if (!raw || !runs.length || !state.sourceId || state.sourceId === "auto") return;
    pendingUrlRivalRef.current = null;
    if (raw === RIVAL_ALL_LABS_ID || raw.toLowerCase() === "top3") {
      setSelectedRivalId(RIVAL_ALL_LABS_ID);
      return;
    }
    const lower = raw.toLowerCase();
    const matched = runs.find(
      (r) => r.id === raw || r.name === raw || r.name.toLowerCase() === lower,
    );
    if (matched && matched.id !== state.sourceId) {
      setSelectedRivalId(matched.id);
    }
  }, [runs, state.sourceId]);

  const rivalOptions = useMemo<RivalComparisonRun[]>(() => {
    const activeN = activeRunEnriched?.agents ?? frame?.agentCount ?? 0;
    const activeLabId = activeRunEnriched?.labId ?? frame?.labId ?? null;
    const realRuns = runs.filter((r) => r.kind === "real" && !r.isSmoke && r.id !== state.sourceId);
    const sameScale = activeN > 0 ? realRuns.filter((r) => (r.agents ?? 0) === activeN) : [];
    const pool = sameScale.length > 0 ? sameScale : realRuns.filter((r) => (r.agents ?? 0) >= 5);
    const enriched = pool.map((r) => enrichRunOption(r));
    enriched.sort((a, b) => (b.finalScore ?? 0) - (a.finalScore ?? 0));

    const hasAct2 = (r: EnrichedRunOption) =>
      (r.afterlifeLastDay ?? 0) > (r.days || 100) && (r.afterlifeLastScore ?? 0) > 0;
    const byAct2Desc = [...enriched]
      .filter(hasAct2)
      .sort((a, b) => (b.afterlifeLastScore ?? 0) - (a.afterlifeLastScore ?? 0));

    // C3-EX-1: Guarantee contrasting frontier labs FIRST with BOTH Act II continuation coverage (e.g. Claude Opus 5.5)
    // AND Day 100 leaders (e.g. Fable 5.2), before filling same-lab siblings.
    const picked: EnrichedRunOption[] = [];
    const pickedIds = new Set<string>();
    const addPicked = (r: EnrichedRunOption) => {
      if (pickedIds.has(r.id)) return false;
      pickedIds.add(r.id);
      picked.push(r);
      return true;
    };
    const seenAct2Labs = new Set<string>();
    const seenD100Labs = new Set<string>();
    const seenModels = new Set<string>();

    // Pass 1A: strongest Act II continuation run from each CONTRASTING lab
    for (const r of byAct2Desc) {
      if (activeLabId && r.labId === activeLabId) continue;
      if (seenAct2Labs.has(r.labId)) continue;
      seenAct2Labs.add(r.labId);
      seenModels.add(r.modelName);
      addPicked(r);
      if (picked.length >= 6) break;
    }
    // Pass 1B: highest Day 100 run from each CONTRASTING lab (if distinct from Pass 1A)
    for (const r of enriched) {
      if (activeLabId && r.labId === activeLabId) continue;
      if (seenD100Labs.has(r.labId)) continue;
      seenD100Labs.add(r.labId);
      seenModels.add(r.modelName);
      addPicked(r);
      if (picked.length >= 9) break;
    }
    // Pass 2: distinct contrasting-lab & same-lab sibling models (preferring Act II runs first)
    for (const r of [...byAct2Desc, ...enriched]) {
      if (picked.length >= 11) break;
      if (seenModels.has(r.modelName)) continue;
      seenModels.add(r.modelName);
      addPicked(r);
    }
    // Pass 3: additional seeds up to 12
    for (const r of enriched) {
      if (picked.length >= 12) break;
      addPicked(r);
    }
    // C7-RF-1: Always include explicitly selected head-to-head rival (even across scales or custom seeds)
    if (selectedRivalId && selectedRivalId !== RIVAL_ALL_LABS_ID && selectedRivalId !== state.sourceId && !pickedIds.has(selectedRivalId)) {
      const explicitMatch = runs.find((r) => r.id === selectedRivalId);
      if (explicitMatch) {
        addPicked(enrichRunOption(explicitMatch));
      }
    }

    return picked.map((r) => {
      const rawSeries = effectiveLoadedSeriesMap.get(r.name);
      const validSeries = isValidAfterlifeSeries(rawSeries) ? rawSeries : null;
      const shortModel = r.modelName.replace(/^Claude\s+/i, "").replace(/^Gemini\s+/i, "").replace(/^GPT-/i, "GPT-");
      const seedSuffix = r.seed ? ` · #${r.seed}` : "";
      return {
        sourceId: r.id,
        runName: r.name,
        label: `${r.modelName}${seedSuffix}`,
        shortLabel: shortModel,
        color: r.labColor || "#e2b466",
        labId: r.labId,
        labName: r.labName,
        agentCount: r.agents ?? activeN,
        act1Points: rivalAct1BySource[r.id] ?? null,
        act2Series: validSeries,
        finalScore: r.finalScore ?? null,
        afterlifeLastScore: validSeries ? validSeries.lastScore : (r.afterlifeLastScore ?? null),
        afterlifeLastDay: validSeries ? validSeries.lastDay : (r.afterlifeLastDay ?? null),
        stallVerified: validSeries ? validSeries.stallVerified === true : r.afterlifeStallVerified === true,
      };
    });
  }, [runs, state.sourceId, selectedRivalId, activeRunEnriched?.agents, activeRunEnriched?.labId, frame?.agentCount, frame?.labId, effectiveLoadedSeriesMap, rivalAct1BySource]);
  rivalOptionsRef.current = rivalOptions;

  useEffect(() => {
    if (!selectedRivalId) {
      setRivalLoading(false);
      return;
    }
    // C3-EX-1: In multi-lab mode, preload BOTH Act I and Act II top distinct-lab representatives so switching acts is instant.
    const targetIds =
      selectedRivalId === RIVAL_ALL_LABS_ID
        ? Array.from(
            new Set([
              ...selectTopDistinctLabRivals(rivalOptions, 3, true).map((r) => r.sourceId),
              ...selectTopDistinctLabRivals(rivalOptions, 3, false).map((r) => r.sourceId),
            ]),
          )
        : [selectedRivalId];
    const targetRuns = targetIds
      .map((id) => runs.find((r) => r.id === id))
      .filter((r): r is RunOption => Boolean(r));
    if (!targetRuns.length) return;
    let alive = true;
    const tasks: Promise<void>[] = [];
    for (const targetRun of targetRuns) {
      if (!rivalAct1BySource[targetRun.id] && !isCorpusOnlyRun(targetRun)) {
        tasks.push(
          loadTimelineSummary(targetRun.id, Math.max(1, targetRun.days || 100))
            .then((pts) => {
              if (!alive || !pts.length) return;
              setRivalAct1BySource((prev) => ({
                ...prev,
                [targetRun.id]: pts.map((d) => ({ day: d.day, score: d.score })),
              }));
            })
            .catch(() => { /* keep honest empty state */ }),
        );
      }
      const hasAfterlifeCatalog = (targetRun.afterlifeLastDay ?? 0) > (targetRun.days || 100);
      if (hasAfterlifeCatalog && !effectiveLoadedSeriesMap.get(targetRun.name)) {
        tasks.push(
          loadRunAfterlifeResult(targetRun.name)
            .then((res) => {
              if (!alive) return;
              if (res.status === "ok" && res.series && isValidAfterlifeSeries(res.series)) {
                handleSharedSeriesFetched([[targetRun.name, res.series]]);
              }
            })
            .catch(() => { /* keep honest empty state */ }),
        );
      }
    }
    if (!tasks.length) {
      setRivalLoading(false);
      return;
    }
    setRivalLoading(true);
    Promise.allSettled(tasks).finally(() => {
      if (alive) setRivalLoading(false);
    });
    return () => { alive = false; };
  }, [selectedRivalId, rivalOptions, runs, rivalAct1BySource, effectiveLoadedSeriesMap, handleSharedSeriesFetched]);

  const handleSelectRivalAtDay = useCallback((rivalSourceId: string, day: number, inAct2: boolean) => {
    const targetRun = runsRef.current.find((r) => r.id === rivalSourceId);
    if (!targetRun) return;
    if (isCorpusOnlyRun(targetRun)) {
      selectRunOption(targetRun);
      return;
    }
    const prevSource = stateRef.current.sourceId;
    const prevIsReal = runsRef.current.some((r) => r.id === prevSource && r.kind === "real");
    pendingSwapRivalRef.current = prevIsReal ? prevSource : null;
    setCorpusNotice(null);
    setFocusMessageId(null);
    const resolved = resolveInitialSource(runsRef.current, targetRun.id);
    const maxAct1 = Math.max(1, targetRun.days || 100);
    const rivalMaxAfter = targetRun.afterlifeLastDay ?? 0;
    if (inAct2 && rivalMaxAfter > maxAct1) {
      const clampedAfter = Math.max(maxAct1 + 1, Math.min(rivalMaxAfter, Math.round(day)));
      patchState({
        sourceId: resolved.sourceId,
        day: maxAct1,
        playing: false,
        selectedSeat: null,
        selectedPolicyId: null,
        selectedCartId: null,
        selectedBuilding: null,
      });
      setAfterlifeDay(clampedAfter);
    } else {
      setAfterlifeDay(null);
      patchState({
        sourceId: resolved.sourceId,
        day: Math.max(1, Math.min(maxAct1, Math.round(day))),
        playing: false,
        selectedSeat: null,
        selectedPolicyId: null,
        selectedCartId: null,
        selectedBuilding: null,
      });
    }
  }, [patchState, selectRunOption]);

  // ── C3-EX-3: Launch curated Strategic Gap Story from RunSelectorFunnel ──
  const handleLaunchStory = useCallback((story: StrategicGapStory) => {
    const targetRun = runsRef.current.find((r) => r.id === story.run.id) ?? story.run;
    if (isCorpusOnlyRun(targetRun)) {
      selectRunOption(targetRun);
      return;
    }
    setStoryActive(false);
    setCorpusNotice(null);
    setFocusMessageId(null);
    const resolved = resolveInitialSource(runsRef.current, targetRun.id);
    const maxAct1 = Math.max(1, targetRun.days || 100);
    const maxAfter = targetRun.afterlifeLastDay ?? 0;
    const nextRival = story.rivalId && story.rivalId !== resolved.sourceId ? story.rivalId : null;
    if (resolved.sourceId === stateRef.current.sourceId) {
      setSelectedRivalId(nextRival);
    } else {
      pendingSwapRivalRef.current = nextRival;
    }
    setProductionOpen(Boolean(story.productionOpen));
    if (story.era === "machine" && maxAfter > maxAct1) {
      const clampedAfter = Math.max(maxAct1 + 1, Math.min(maxAfter, Math.round(story.day)));
      patchState({
        sourceId: resolved.sourceId,
        day: maxAct1,
        view: story.view,
        splitCompare: Boolean(story.splitCompare),
        playing: false,
        selectedSeat: null,
        selectedPolicyId: null,
        selectedCartId: null,
        selectedBuilding: null,
      });
      setAfterlifeDay(clampedAfter);
    } else {
      setAfterlifeDay(null);
      patchState({
        sourceId: resolved.sourceId,
        day: Math.max(1, Math.min(maxAct1, Math.round(story.day))),
        view: story.view,
        splitCompare: Boolean(story.splitCompare),
        playing: false,
        selectedSeat: null,
        selectedPolicyId: null,
        selectedCartId: null,
        selectedBuilding: null,
      });
    }
  }, [patchState, selectRunOption]);

  // C7-RF-1: 1-click Head-to-Head "Compare A vs B" launch from Browse Runs
  const handleCompareRuns = useCallback(
    (runA: RunOption, runB: RunOption) => {
      const targetA = runsRef.current.find((r) => r.id === runA.id) ?? runA;
      const targetB = runsRef.current.find((r) => r.id === runB.id) ?? runB;
      if (isCorpusOnlyRun(targetA)) {
        selectRunOption(targetA);
        return;
      }
      setStoryActive(false);
      setCorpusNotice(null);
      setFocusMessageId(null);
      setArchiveOpen(false);
      setScoresOpen(false);
      setRunStudioOpen(false);
      setAfterlifeDay(null);
      const resolvedA = resolveInitialSource(runsRef.current, targetA.id);
      const nextRival = targetB.id && targetB.id !== resolvedA.sourceId ? targetB.id : null;
      if (resolvedA.sourceId === stateRef.current.sourceId) {
        setSelectedRivalId(nextRival);
      } else {
        pendingSwapRivalRef.current = nextRival;
      }
      setProductionOpen(true);
      patchState({
        sourceId: resolvedA.sourceId,
        day: resolvedA.defaultDay,
        playing: false,
        selectedSeat: null,
        selectedPolicyId: null,
        selectedCartId: null,
        selectedBuilding: null,
      });
    },
    [patchState, selectRunOption],
  );

  // ── EX-1: Interactive 4-Beat "Why Policies Compound" Story Walkthrough ──
  const applyStoryBeat = useCallback((beatIdx: number) => {
    const safeIdx = Math.max(0, Math.min(STORY_BEAT_IDS.length - 1, beatIdx));
    const beatId = STORY_BEAT_IDS[safeIdx]!;
    const safeTotal = Math.max(1, frameRef.current?.totalDays ?? 100);
    const curMaxAfter = validAfterlifeSeries?.lastDay ?? activeRunEnriched?.afterlifeLastDay ?? 0;
    const canEnterAct2 = !afterlifeInvalid && !activeAfterlifeUnavailable && curMaxAfter > safeTotal;

    if (beatId === "agents-policies") {
      setAfterlifeDay(null);
      setProductionOpen(false);
      const midDay = Math.max(1, Math.min(safeTotal, Math.round(safeTotal * 0.55)));
      patchState({ day: midDay, view: "policies", splitCompare: false, playing: false });
      triggerShowcaseCameraPreset("overview", true);
    } else if (beatId === "division-of-labor") {
      setAfterlifeDay(null);
      setProductionOpen(false);
      patchState({ view: "trade", splitCompare: true, playing: false });
    } else if (beatId === "agents-removed") {
      patchState({ view: "city", splitCompare: false, playing: false });
      if (canEnterAct2) {
        const targetAct2 = Math.max(safeTotal + 1, Math.min(curMaxAfter, Math.round(safeTotal + (curMaxAfter - safeTotal) * 0.55)));
        scrubAfterlifeDay(targetAct2);
        setProductionOpen(true);
      } else {
        setProductionOpen(true);
      }
    } else if (beatId === "compare-models") {
      patchState({ view: "city", splitCompare: false, playing: false });
      setProductionOpen(true);
      if (rivalOptions.length > 0 && !selectedRivalId) {
        const distinct = selectTopDistinctLabRivals(rivalOptions, 3);
        setSelectedRivalId(distinct.length >= 2 ? RIVAL_ALL_LABS_ID : rivalOptions[0]!.sourceId);
      }
    }
  }, [validAfterlifeSeries?.lastDay, activeRunEnriched?.afterlifeLastDay, afterlifeInvalid, activeAfterlifeUnavailable, patchState, triggerShowcaseCameraPreset, scrubAfterlifeDay, rivalOptions, selectedRivalId]);

  const startStoryWalkthrough = useCallback(() => {
    stopWelcomeTour();
    setHubSection(null);
    setAchievementsOpen(false);
    setRailMenu("none");
    setShareOpen(false);
    setCraftOpen(false);
    setInfoOpen(false);
    setHelpOpen(false);
    setStoryActive(true);
    setStoryAuto(true);
    setStoryBeatIdx(0);
    applyStoryBeat(0);
  }, [stopWelcomeTour, applyStoryBeat]);

  const selectStoryBeat = useCallback((idx: number, manual = true) => {
    const clamped = Math.max(0, Math.min(STORY_BEAT_IDS.length - 1, idx));
    if (manual) setStoryAuto(false);
    setStoryBeatIdx(clamped);
    applyStoryBeat(clamped);
  }, [applyStoryBeat]);

  const closeStoryWalkthrough = useCallback(() => {
    setStoryActive(false);
    setStoryAuto(false);
    patchState({ splitCompare: false, view: "city" });
  }, [patchState]);

  const loadRecordedAct2RunForStory = useCallback(() => {
    const candidates = runsRef.current
      .filter((r) => r.kind === "real" && !r.isSmoke && !isCorpusOnlyRun(r) && (r.afterlifeLastDay ?? 0) > (r.days || 100))
      .sort((a, b) => (b.afterlifeLastScore ?? b.finalScore ?? 0) - (a.afterlifeLastScore ?? a.finalScore ?? 0));
    const best = candidates[0];
    if (!best) {
      openArchiveModal();
      return;
    }
    const maxA = best.afterlifeLastDay ?? 400;
    const midAfter = Math.round(((best.days || 100) + maxA) / 2);
    handleSelectRivalAtDay(best.id, midAfter, true);
    setProductionOpen(true);
  }, [handleSelectRivalAtDay, openArchiveModal]);

  useEffect(() => {
    if (!storyActive || !storyAuto) return;
    if (storyBeatIdx >= STORY_BEAT_IDS.length - 1) return;
    const id = window.setTimeout(() => {
      const next = storyBeatIdx + 1;
      setStoryBeatIdx(next);
      applyStoryBeat(next);
    }, 11000);
    return () => window.clearTimeout(id);
  }, [storyActive, storyAuto, storyBeatIdx, applyStoryBeat]);

  const buildingScaleRatio = useMemo(() => {
    const apiRatio = window.__ERIDU_PROTO__?.getBuildingScaleRatio?.();
    if (apiRatio && apiRatio > 0) return apiRatio;
    if (!frame || !telemetry?.instances) return 1;
    return Math.max(1, Math.round(frame.totalBuildings / Math.max(1, telemetry.instances)));
  }, [frame?.totalBuildings, telemetry?.instances]);
  const vw = viewport.w;
  const vh = viewport.h;
  const splitDividerX = state.splitCompare
    ? (sceneRef.current?.getCurtainSplitPx?.() ?? Math.round(splitRatio * vw))
    : undefined;
  const legendWidth = state.splitCompare ? 252 : state.view === "trade" ? 344 : 284;
  const legendHeight = state.view === "signals" ? 495 : state.view === "trade" ? 470 : 340;
  const hudSafeOpts = {
    hasLegend: state.view !== "city" && !state.splitCompare && leftDrawer === "none" && railMenu === "none" && hubSection === null,
    hasInspector: !!(studyOpen || cameraMenu || runStudioOpen || liveDockOpen || dockExpanded || selectedCartResolved || state.selectedBuilding || selectedAgent),
    hasModal: scoresOpen || archiveOpen || shareOpen || hubSection !== null,
    leftRailWidth: railWidth + 26,
    hasSideDrawer: leftDrawer !== "none" || railMenu !== "none",
    splitDividerX,
    legendWidth,
    legendHeight,
  };
  const policyCountBySeat = useMemo(() => {
    const map = new Map<string, number>();
    if (frame) {
      for (const a of frame.agents) map.set(a.seat, a.policyCount);
    }
    return map;
  }, [frame]);
  const frameIdentityKey = frame ? `${frame.sourceId}|${frame.agents.map((a) => a.seat).join(",")}` : "";
  const frameIdentityMap = useMemo(
    () => (frame ? buildAgentIdentityMap(frame.agents) : new Map<string, AgentColorIdentity>()),
    [frameIdentityKey],
  );
  const followTelemetry = useMemo(() => {
    if (directorMode !== "follow" || !followedSeat || !frame) return null;
    const ident = frameIdentityMap.get(followedSeat);
    return deriveFollowTelemetry(
      prevFollowFrame,
      frame,
      followedSeat,
      ident ? { nickname: ident.nickname, baseHex: ident.baseHex } : undefined,
    );
  }, [directorMode, followedSeat, frame, prevFollowFrame, frameIdentityMap]);

  const chronicleEvents = useMemo<ChronicleEventItem[]>(() => {
    if (!frame) return [];
    const validGoodIds = new Set<string>(GOOD_ORDER);
    const asGoodId = (raw: string | null | undefined): GoodId | null => {
      if (!raw) return null;
      const g = raw.trim().toLowerCase();
      return validGoodIds.has(g) ? (g as GoodId) : null;
    };
    const stripQuotes = (raw: string | null | undefined): string => {
      if (!raw) return "";
      return cleanGovernorLabel(raw)
        .replace(/^[\s"“”'‘’]+|[\s"“”'‘’]+$/g, "")
        .replace(/\s+/g, " ")
        .trim();
    };
    const agentBySeat = new Map<string, AgentDistrictData>();
    for (const a of frame.agents) agentBySeat.set(a.seat, a);
    const govInfo = (seat: string | null | undefined) => {
      if (!seat) return { seat: null, agentIndex: null, governorName: null, houseHex: null };
      const ag = agentBySeat.get(seat);
      const id = frameIdentityMap.get(seat);
      return {
        seat,
        agentIndex: ag?.index ?? null,
        governorName: cleanGovernorLabel(id?.nickname ?? ag?.displayName ?? agentName(seat)),
        houseHex: id?.baseHex ?? null,
      };
    };

    const items: ChronicleEventItem[] = [];
    const seenIds = new Set<string>();
    const pushItem = (ev: ChronicleEventItem) => {
      if (!ev.id || seenIds.has(ev.id)) return;
      seenIds.add(ev.id);
      items.push(ev);
    };

    // 1. Live StoryBeat log (accumulated during playback & Act II transitions)
    for (const beat of chronicleLog) {
      const seat = beat.seat ?? beat.focus.seat ?? null;
      const gov = govInfo(seat);
      const category: ChronicleCategory =
        beat.kind === "castle_up" || beat.kind === "monument_done" || beat.kind === "monument_started"
          ? "citadel"
          : beat.kind === "policy_surge" || beat.kind === "inference_shutoff" || beat.kind === "machine_multiple" || beat.kind === "machine_stall"
            ? "policy"
            : beat.kind === "trade_boom"
              ? "trade"
              : beat.kind === "first_guild" || beat.kind === "tower_rises"
                ? "building"
                : "speech";
      const buildingKind =
        beat.kind === "castle_up"
          ? "citadel"
          : beat.kind === "first_guild"
            ? "guildHall"
            : beat.kind === "tower_rises"
              ? "greatHouse"
              : null;
      const siteLabel =
        beat.focus.kind === "castle"
          ? "Citadel"
          : beat.kind === "first_guild"
            ? "Guild Hall"
            : gov.governorName ?? null;
      const importance =
        beat.kind === "castle_up" ||
        beat.kind === "monument_done" ||
        beat.kind === "inference_shutoff" ||
        beat.kind === "machine_multiple"
          ? "important"
          : "standard";
      pushItem({
        id: `beat:${beat.id}`,
        day: beat.day,
        category,
        importance,
        headline: stripQuotes(beat.title),
        body: stripQuotes(beat.line),
        ...gov,
        buildingKind,
        buildingLevel: beat.kind === "castle_up" ? resolveRecordedCastleLevel(frame) : null,
        siteLabel,
        worldPos: beat.focus.pos ?? null,
      });
    }

    // 2. Unlocked Wonders grounded in score timeline (3D monument studio thumbnails)
    const unlockedWonders = resolveUnlockedWonders(frame.score);
    for (const w of unlockedWonders.slice(-4).reverse()) {
      const reachedDay = resolveWonderReachedDay(w.threshold, timeline) ?? frame.day;
      if (reachedDay > frame.day) continue;
      pushItem({
        id: `wonder:${w.key}`,
        day: reachedDay,
        category: "citadel",
        importance: "important",
        headline: `${w.name} unveiled`,
        body: `${w.proclamationDetail} (${w.shortThreshold} score milestone)`,
        buildingKind: w.key,
        siteLabel: w.name,
      });
    }

    // 3. Sovereign Citadel recorded level (actual 3D Citadel thumbnail at exact level)
    const recordedCastleLvl = resolveRecordedCastleLevel(frame);
    if (recordedCastleLvl >= 1) {
      const castleMilestone =
        [...(frame.milestones ?? [])]
          .reverse()
          .find((m) => m.kind === "castle" && m.day <= frame.day) ?? null;
      pushItem({
        id: `citadel:L${recordedCastleLvl}`,
        day: castleMilestone?.day ?? frame.day,
        category: "citadel",
        importance: "important",
        headline: `Sovereign Citadel · Level ${recordedCastleLvl}`,
        body: `${fmtStat(frame.totalBuildings)} buildings across ${frame.agentCount} governor districts`,
        buildingKind: "citadel",
        buildingLevel: recordedCastleLvl,
        siteLabel: "Citadel",
      });
    }

    // 4. Guild Halls & major district workshops (3D building thumbnails + house stripe)
    const guildLeaders = [...frame.agents]
      .filter((a) => a.guildHallCount > 0)
      .sort((a, b) => b.guildHallCount - a.guildHallCount || b.wealth - a.wealth)
      .slice(0, 3);
    guildLeaders.forEach((a, gIdx) => {
      const gov = govInfo(a.seat);
      pushItem({
        id: `guild:${a.seat}`,
        day: frame.day,
        category: "building",
        importance: gIdx === 0 && unlockedWonders.length === 0 ? "important" : "standard",
        headline: `${gov.governorName} raises ${a.guildHallCount === 1 ? "a Guild Hall" : `${a.guildHallCount} Guild Halls`}`,
        body: `${a.totalBuildings} district buildings · ${a.policyCount} standing policies`,
        ...gov,
        buildingKind: "guildHall",
        siteLabel: `${gov.governorName} Guild Hall`,
      });
    });

    // Recent construction/upgrade actions from agent action logs (actual 3D workshop thumbnails)
    const buildActions: Array<{ day: number; seat: string; detail: string; kind: "built" | "upgraded" }> = [];
    for (const a of frame.agents) {
      for (const act of a.recentActions ?? []) {
        if ((act.kind === "built" || act.kind === "upgraded") && act.day <= frame.day) {
          buildActions.push({ day: act.day, seat: a.seat, detail: act.detail, kind: act.kind });
        }
      }
    }
    buildActions.sort((x, y) => y.day - x.day);
    for (const act of buildActions.slice(0, 3)) {
      const gov = govInfo(act.seat);
      const lower = act.detail.toLowerCase();
      const roleMatch =
        lower.includes("guild") ? "guildHall"
        : lower.includes("great house") ? "greatHouse"
        : lower.includes("bakery") ? "bakery"
        : lower.includes("kiln") ? "kiln"
        : lower.includes("winery") ? "winery"
        : lower.includes("weavery") ? "weavery"
        : lower.includes("joinery") ? "joinery"
        : lower.includes("farm") ? "farm"
        : lower.includes("clay") ? "clay pit"
        : lower.includes("woodlot") ? "woodlot"
        : lower.includes("flax") ? "flax field"
        : "house";
      pushItem({
        id: `build:${act.seat}:${act.day}:${roleMatch}`,
        day: act.day,
        category: "building",
        importance: "detail",
        headline: `${act.kind === "upgraded" ? "Upgraded" : "Built"} ${stripQuotes(act.detail)}`,
        body: `${gov.governorName} district expansion`,
        ...gov,
        buildingKind: roleMatch,
        siteLabel: roleMatch === "guildHall" ? "Guild Hall" : roleMatch === "greatHouse" ? "Great House" : roleMatch,
      });
    }

    // 5. Most active Policies compiled & firing today
    const activePolicies: Array<{ seat: string; policy: PolicyRecord }> = [];
    for (const a of frame.agents) {
      for (const p of a.policies ?? []) {
        if (!p.paused && (p.firedToday > 0 || p.loopPassesToday > 0)) {
          activePolicies.push({ seat: a.seat, policy: p });
        }
      }
    }
    activePolicies.sort(
      (x, y) =>
        y.policy.firedToday - x.policy.firedToday ||
        y.policy.loopPassesToday - x.policy.loopPassesToday,
    );
    for (const entryPol of activePolicies.slice(0, 4)) {
      const gov = govInfo(entryPol.seat);
      const title = sentenceCasePolicyTitle(humanizePolicyName(entryPol.policy.name || entryPol.policy.id));
      const summary = describePolicy(
        entryPol.policy,
        frame.day,
        (s: string) => govInfo(s).governorName ?? s,
      );
      const plainSummary =
        summary.when && summary.action
          ? `When ${summary.when} → ${summary.action}`
          : summary.action || `${entryPol.policy.firedToday} runs today`;
      pushItem({
        id: `policy:${entryPol.seat}:${entryPol.policy.id}`,
        day: frame.day,
        category: "policy",
        importance: "standard",
        headline: title,
        body: plainSummary,
        ...gov,
        policyId: entryPol.policy.id,
        siteLabel: `${gov.governorName} policies`,
      });
    }

    // 6. Major recorded Trade shipments (painted gouache GoodIcon)
    const topCarts = [...(frame.carts ?? [])]
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 4);
    for (const cart of topCarts) {
      const gov = govInfo(cart.fromSeat);
      const goodId = asGoodId(cart.good);
      const destLabel =
        cart.toKind === "castle"
          ? "Citadel"
          : cart.toKind === "harbor"
            ? "Harbor"
            : govInfo(cart.toSeat).governorName ?? cart.toSeat;
      const goodLabel = humanizeIdentifier(cart.good);
      pushItem({
        id: `trade:${cart.id}`,
        day: cart.day ?? frame.day,
        category: "trade",
        importance: "detail",
        headline: `${fmtStat(cart.qty)} ${goodLabel} dispatched to ${destLabel}`,
        body: `${gov.governorName ?? cart.fromSeat} · ${cart.by === "policy" ? "Automated caravan" : "Direct dispatch"}`,
        ...gov,
        good: goodId,
        siteLabel: destLabel,
      });
    }

    // 7. Latest Town Board statements (clean prose, zero surrounding quotes or Agent-N clutter)
    const boardList = [...(frame.boardPosts ?? [])]
      .filter((bp) => bp.text && bp.text.trim().length > 0 && bp.day <= frame.day)
      .sort((a, b) => b.day - a.day || (b.updatedToday ? 1 : 0) - (a.updatedToday ? 1 : 0))
      .slice(0, 5);
    for (const post of boardList) {
      const gov = govInfo(post.seat);
      const cleanBody = stripQuotes(post.text);
      if (!cleanBody) continue;
      pushItem({
        id: `board:${post.seat}:${post.day}:${post.version}`,
        day: post.day,
        category: "speech",
        importance: "detail",
        headline: `${gov.governorName} posted to the Town Board`,
        body: cleanBody,
        ...gov,
        siteLabel: gov.governorName ?? post.seat,
      });
    }

    const catPriority: Record<ChronicleCategory, number> = {
      citadel: 5,
      building: 4,
      policy: 3,
      trade: 2,
      speech: 1,
    };
    items.sort((a, b) => b.day - a.day || catPriority[b.category] - catPriority[a.category]);
    return items.slice(0, 32);
  }, [frame, chronicleLog, timeline, frameIdentityMap]);
  const searchMatches = useMemo(() => {
    if (!frame) return [];
    const base = filterAgents(frame.agents, state.searchQuery, 8);
    const q = state.searchQuery.trim().toLowerCase();
    if (!q) return base;
    const seen = new Set(base.map((a) => a.seat));
    const nickMatches = frame.agents.filter((a) => {
      if (seen.has(a.seat)) return false;
      const nick = frameIdentityMap.get(a.seat)?.nickname.toLowerCase() ?? "";
      return nick.includes(q);
    });
    return [...nickMatches, ...base].slice(0, 8);
  }, [frame, frameIdentityMap, state.searchQuery]);
  const splitTags = useMemo(() => splitViewTags(state.view, frame?.day ?? state.day), [state.view, frame?.day, state.day]);
  const replayFromStart = useCallback(() => {
    setAfterlifeDay(null);
    setEndOfRun(false);
    patchState({ day: 1, playing: true });
  }, [patchState]);
  const splitDraggingRef = useRef(false);

  const eventsUnavailable = Boolean(frame?.eventsUnavailable);
  const eventsLoadError = frame?.eventsLoadError ?? null;
  const retryCurrentDay = useCallback(() => {
    clearResearchDayCache(stateRef.current.sourceId, stateRef.current.day);
    setRetryNonce((n) => n + 1);
  }, []);

  // Only a boundary crossing starts a sunrise. A warm, already presented
  // frame has no pending presentation callback, so also check its identity.
  useEffect(() => {
    if (!inCity(screen) || (screen === "explore" && explorerMode !== "world")) { cancelGameArrival(); setDoorReady(true); return; }
    if (!isArriving()) return;
    if (presented && presented.sourceId === state.sourceId && presented.day === state.day) finishArrival();
  }, [screen,explorerMode,presented,state.sourceId,state.day]);

  const openExplorerHub = useCallback(() => {
    setExplorerMode("hub");
    setResearchFindingId(null);
    setArchiveOpen(false);
    setScoresOpen(false);
    setInfoOpen(false);
    setShareOpen(false);
    setCraftOpen(false);
    setHubSection(null);
    setAchievementsOpen(false);
    setRailMenu("none");
    setDockOpen(false);
    setSeatDirectoryOpen(false);
    setScreen("explore");
    patchState({ playing: false });
    history.replaceState(null, "", screenHref("explore"));
  }, [patchState]);

  const enterWorldMode = useCallback((runName?: string, view?: { day?: number; lens?: string }) => {
    setExplorerMode("world");
    setResearchFindingId(null);
    if (runName && runName !== "auto") {
      history.replaceState(null, "", buildShareLinkUrl(location.pathname, { run: runName, day: view?.day, lens: view?.lens }));
    } else {
      const q = new URLSearchParams(location.search);
      q.delete("mode");
      q.delete("finding");
      const qs = q.toString();
      history.replaceState(null, "", location.pathname + (qs ? `?${qs}` : ""));
    }
  }, []);

  const launchResearchExplorer = useCallback((findingId?: string) => {
    setResearchFindingId(findingId ?? null);
    setExplorerMode("research");
    setArchiveOpen(false);
    setScoresOpen(false);
    setInfoOpen(false);
    setShareOpen(false);
    setCraftOpen(false);
    setHubSection(null);
    setAchievementsOpen(false);
    setRailMenu("none");
    setDockOpen(false);
    setSeatDirectoryOpen(false);
    setScreen("explore");
    patchState({ playing: false });
    const q = new URLSearchParams();
    q.set("mode", "research");
    if (findingId) q.set("finding", findingId);
    history.replaceState(null, "", `${screenHref("explore")}?${q.toString()}`);
  }, [patchState]);

  const hubRuns = useMemo(
    () => (screen === "explore" && explorerMode === "hub" ? runs.map(enrichRunOption) : []),
    [screen, explorerMode, runs],
  );
  const navigate = (next: Screen, selectedStory = story) => {
    // The light pages are their own bundle. The documentary is the one part of Research that plays inside a city.
    if (isRouted(next) && !inCity(next) && !(next === "research" && researchRequest.current)) {
      location.assign(screenHref(next));
      return;
    }
    if (inCity(next) && !inCity(roomRef.current) && roomRef.current !== "research" &&
        !["gallery","classic","cinema"].some(key=>new URLSearchParams(location.search).has(key))) {
      beginGameArrival(true);
      setDoorReady(false);
    }
    if (next !== screen) history.replaceState(null,"",next === "research"
      ? screenHref("explore") + "?screen=research&chapter=" + (researchRequest.current?.chapter ?? "intro")
      : buildShareLinkUrl(location.pathname, { screen: next }));
    if (screen === next && next === "tutorial") return;
    if (screen === next && next === "watch") { episode.context.openShelf(); return; }
    if (screen === "research" && next !== "research") {
      setResearchLightsOut(false);
      setResearchCurtain(null);
    }
    if (next === "research") {
      setResearchRoute(researchRequest.current ?? {});
      researchRequest.current = null;
    }
    if (next !== "explore") setResearchReturn(null);
    setScreen(next);
    setFigure(null);
    setHelpOpen(false);
    setCorpusNotice(null);
    setSeatDirectoryOpen(false);
    setDockOpen(false);
    setHubSection(null);
    setAchievementsOpen(false);
    setRailMenu("none");
    setArchiveOpen(false);
    setScoresOpen(false);
    setInfoOpen(false);
    setShareOpen(false);
    setCraftOpen(false);
    setRunStudioOpen(false);
    setLiveDockOpen(false);
    setStudyOpen(false);
    setCameraMenu(false);
    setStoryActive(false);
    setChronicleLogOpen(false);
    setLeftDrawer("none");
    if (next === "explore") return;
    if (next !== "swarm") { setLiveGameBridge(null); setLiveSeatTags(null); }
    stopWelcomeTour();
    setProductionOpen(false);
    setVessel(null);
    if (["watch","tutorial","swarm"].includes(next)) {
      setAfterlifeDay(null);
      setSkylineActive(false);
      setFollowingLive(false);
      setModeClean("free");
      selectLens("city");
      const target = next === "watch" ? selectedStory : DEFAULT_EPISODE;
      const day = next === "watch" ? Math.min(episode.displayDay(episode.engine?.getState().day ?? 1),target.day)
        : next === "tutorial" ? 1 : target.day;
      patchState({ view:"city", playing:false, selectedSeat:null, selectedPolicyId:null, selectedBuilding:null,
        selectedCartId:null, splitCompare:false, atmospherePreset:"dawn_rise",
        livingCity:true, levelPreviewOverride:null, sourceId:heroRun(runs,target)?.id ?? (catalogSettled ? target.runId : "auto"), day });
    } else if (next === "research") {
      setAfterlifeDay(null);
      patchState({playing:false,splitCompare:false,selectedSeat:null,selectedBuilding:null,levelPreviewOverride:null});
    }
    // Studio preserves live playback and normal speed so users can pan and watch the city develop.
  };
  const showAtlas = () => { if (screen !== "explore") navigate("explore"); setAtlasSearch(""); openArchiveModal(); };
  const enterShowcase = () => {
    navigate("explore");
    setAfterlifeDay(null);
    patchState({sourceId:IMPERIAL_MONUMENTS_SHOWCASE_ID,day:100,playing:false,view:"city",splitCompare:false,
      selectedBuilding:null,selectedSeat:null,levelPreviewOverride:null,atmospherePreset:"golden_harbor"});
    window.requestAnimationFrame(() => triggerShowcaseCameraPreset("overview", true));
  };
  useEffect(() => {
    if (screen === "explore" && presented?.sourceId === IMPERIAL_MONUMENTS_SHOWCASE_ID && sceneRef.current) {
      triggerShowcaseCameraPreset("overview", true);
    }
  }, [screen, presented?.sourceId, triggerShowcaseCameraPreset]);
  const openResearchAt = (route: ResearchRoute) => {
    researchRequest.current = route;
    navigate("research");
  };
  function setResearchCurtain(curtain: { ratio: number; view: InfoView } | null) {
    if (!curtain && !stateRef.current.splitCompare) return;
    sceneRef.current?.setCurtainSplit(!!curtain, curtain?.ratio ?? 0.5, curtain?.view);
    patchState(curtain ? { splitCompare: true, splitRatio: curtain.ratio, view: curtain.view } : { splitCompare: false });
  }
  function setResearchLightsOut(on: boolean) {
    if (researchLightsOut.current === on) return;
    researchLightsOut.current = on;
    if (on) {
      sceneRef.current?.setInferenceState?.("shutting", { durationMs: 3200 });
      soundscape.triggerCue("shutoff");
    } else sceneRef.current?.setInferenceState?.(afterlifeDayRef.current != null ? "machine" : "live");
  }
  const inspectCity = (binding: FindingBinding) => {
    const run = runs.find(r=>r.name===binding.runId || r.id===binding.runId);
    if (!run || run.kind==="synthetic" || isCorpusOnlyRun(run)) return false;
    setLoadError(null);
    setResearchCurtain(null);
    setAfterlifeDay(binding.era==="act2" ? binding.day : null);
    patchState({sourceId:run.id,day:Math.min(binding.day,100),playing:false,
      selectedSeat:null,selectedBuilding:null,splitCompare:false,view:binding.lens,atmospherePreset:"golden_harbor"});
    return true;
  };
  const startWatchEpisode = (target: EpisodeManifestEntry = DEFAULT_EPISODE) => {
    if (target.status !== "playable") return;
    setStory(target);
    let userMuted = false;
    try {
      userMuted = window.localStorage.getItem("eridu.audio.userMuted") === "1";
    } catch {
      userMuted = false;
    }
    if (!userMuted && !soundscape.isEnabled()) {
      soundscape.setEnabled(true);
      setAudioEnabled(true);
      setState((prev) => ({ ...prev, soundFeedback: true }));
    }
    navigate("watch",target);
  };
  const openCity = (runId: string) => {
    const run = runs.find(r => r.name === runId || r.id === runId);
    navigate("explore");
    if (run) selectRunOption(run);
    else { setAtlasSearch(runId); openArchiveModal(); }
  };
  const openCityWithOptions = (
    runId: string,
    opts?: OpenCityRunOptions & { curtain?: { rightView: InfoView; ratio: number } },
  ) => {
    const targetRun = runs.find((r) => r.id === runId || r.name === runId);
    if (targetRun && isCorpusOnlyRun(targetRun)) {
      navigate("explore");
      setCorpusNotice(
        `Recorded 3D replay for ${targetRun.name} is archived in the full corpus. Showing benchmark figures or pick a packed 3D city from the archive.`,
      );
      return;
    }
    // Without a catalog row, a run with a known pack still opens.
    const resolved = targetRun ? resolveInitialSource(runsRef.current, targetRun.id)
      : FAST_START_PACKS[runId] ? { sourceId: `runs/${runId}/export` } : null;
    setCorpusNotice(null);
    navigate("explore");
    const targetEra = opts?.era ?? (opts?.day != null && opts.day > 100 ? "act2" : "act1");
    const targetDay = opts?.day ?? 1;
    setAfterlifeDay(targetEra === "act2" ? Math.max(101, targetDay) : null);
    setEndOfRun(false);
    setFocusMessageId(null);
    const nextLens = (opts?.lens as InfoView | undefined) ?? (targetEra === "act2" ? "score" : "city");
    selectLens(nextLens);
    patchState({
      ...(resolved ? { sourceId: resolved.sourceId } : targetRun ? { sourceId: targetRun.id } : {}),
      day: Math.max(1, Math.min(100, targetDay)),
      playing: opts?.day == null || (targetDay === 1 && targetEra === "act1"),
      speed: 1,
      view: opts?.curtain?.rightView ?? nextLens,
      splitCompare: Boolean(opts?.curtain),
      ...(opts?.curtain ? { splitRatio: opts.curtain.ratio } : {}),
      selectedSeat: null,
      selectedPolicyId: null,
      selectedBuilding: null,
      selectedCartId: null,
    });
  };
  const openCuriosityQuest = (quest: CuriosityQuest) => {
    openCityWithOptions(quest.targetRun, {
      day: quest.targetDay,
      era: quest.targetEra,
      lens: quest.targetLens,
    });
    patchState({ playing: false });
    if (quest.openPanel === "board" || quest.openPanel === "messages") {
      setEast({ mode: "all", collapsed: false });
    }
  };
  const studioTool = (open: () => void) => () => { navigate("explore"); open(); };
  useRoomKeys(navigate, () => {
    if (screen !== "explore") navigate("explore");
    toggleHubSection("citizens");
  }, !doorReady || !!lastThoughtState || state.cinema || cinemaRenderActive || archiveOpen || shareOpen || scoresOpen || (screen === "explore" && explorerMode !== "world"));
  usePlatformSeoSync({ screen, ep: episode.link.ep, ch: episode.link.ch, t: episode.link.t, run: frame?.runName ?? null,
    day: effectiveAfterlifeDay ?? frame?.day ?? null, era: effectiveAfterlifeDay != null ? "act2" : "act1", lens: state.view,
    follow: state.selectedSeat, curtain: state.splitCompare ? state.view : null, sky: state.atmospherePreset, from: episode.link.from, figure });
  const showAfterlifeBanner = false;

  return (
    <div ref={shellRef} data-platform={platformOf(screen)} data-presented-run={presented?.runName} data-presented-day={presented?.day} data-machine-day={effectiveAfterlifeDay ?? undefined} data-presented={!!presented} data-screen={screen} data-theme={theme} data-lens={state.view} data-citadel-level={frame ? resolveRecordedCastleLevel(frame, state.levelPreviewOverride) : undefined} class={`obs-shell has-topnav${state.cinema ? " cinema" : ""}${state.splitCompare ? " split" : ""}${!state.playing && !state.cinema ? " paused" : ""}${effectiveAfterlifeDay != null ? " in-act2" : ""}${hubSection !== null ? " hub-open" : ""}`}>
      {/* Full-Bleed Daylight 3D City Canvas */}
      <div class="obs-stage">
        <canvas ref={canvasRef} class="obs-canvas" />

        {/* Honest Act II Machine Simulation Banner (deduplicated single status badge; hidden when any major modal is open!) */}
        {showAfterlifeBanner && frame && (() => {
          const vSeries = afterlifeSeries as MaybeValidatedSeries | null;
          const isStalledStop = Boolean(
            vSeries
              ? (vSeries.stallVerified === true && vSeries.lastDay < protocolTargetDay)
              : (activeRunEnriched?.afterlifeStallVerified === true && (activeRunEnriched.afterlifeLastDay ?? protocolTargetDay) < protocolTargetDay),
          );
          const stopDay = vSeries?.lastDay ?? activeRunEnriched?.afterlifeLastDay ?? null;
          const isAlertState = machineDisplay.status === "error" || machineDisplay.status === "invalid" || Boolean(activeAfterlifeUnavailable);
          const validAct2Telemetry = hasValidAfterlifeTelemetry(machineDisplay, validAfterlifeSeries);
          const showClampedPill = Boolean(clampedNotice && !isAlertState && !isStalledStop);
          const showIncompletePill = Boolean(
            !isAlertState && !showClampedPill && vSeries && !vSeries.stallVerified && vSeries.regime === "incomplete",
          );
          return (
            <div class="obs-afterlife-banner" role="status" aria-live="polite">
              <span class="ab-tag">Day {frame.totalDays} 3D Snapshot</span>
              <span class="ab-sep">·</span>
              <span class="ab-main">
                <b>Machine Simulation Day {effectiveAfterlifeDay}</b>
                {` / ${protocolTargetDay}`}
                {isStalledStop && stopDay ? ` · Stopped at D${stopDay}` : ""}{" "}
                <em>{validAct2Telemetry ? "(0 LLM calls)" : "(Machine protocol · 0-LLM)"}</em>
              </span>
              {showClampedPill && <span class="obs-clamped-notice">{clampedNotice}</span>}
              {showIncompletePill && vSeries && (
                <span class="obs-clamped-notice">Incomplete · Last recorded D{vSeries.lastDay}</span>
              )}
              <span class="ab-sep">·</span>
              <span class="ab-metric">
                Score <b data-act2-score="banner">{machineDisplay.dayScoreText}</b>
                {machineDisplay.status === "ok" && machineDisplay.dailyGain != null && (
                  <small> ({machineDisplay.dailyGainText})</small>
                )}
              </span>
              {isAlertState ? (
                <>
                  <span class="obs-clamped-notice" role="alert">
                    {machineDisplay.status === "invalid"
                      ? `Validation failed · ${formatValidationReason(machineDisplay.errorReason)}${vSeries && vSeries.lastDay < protocolTargetDay ? ` (last D${vSeries.lastDay})` : ""}`
                      : activeAfterlifeUnavailable?.kind === "missing"
                        ? "Missing (404)"
                        : "Continuation unavailable"}
                  </span>
                  <button type="button" class="ab-btn primary" onClick={retryAfterlife}>
                    {machineDisplay.status === "invalid" ? "Reload" : "Retry"}
                  </button>
                </>
              ) : machineDisplay.status === "missing" ? (
                <span class="obs-clamped-notice">No post-agent continuation recorded</span>
              ) : (
                <button type="button" class="ab-btn primary" onClick={() => openEconomyModal("trends")}>
                  Trajectory 1→{validAfterlifeSeries?.lastDay ?? activeRunEnriched?.afterlifeLastDay ?? protocolTargetDay}
                </button>
              )}
              <button type="button" class="ab-btn" onClick={() => { setClampedNotice(null); setAfterlifeDay(null); }}>
                Return to D{frame.totalDays}
              </button>
            </div>
          );
        })()}

        {/* Non-Error Corpus-Only Replay Notice (when clicking a tracked-corpus run on a fresh clone without local runs/) */}
        {!state.cinema && corpusNotice && (
          <div class="obs-afterlife-banner" role="status" aria-live="polite" data-corpus-notice="true">
            <span class="ab-tag">Tracked Corpus</span>
            <span class="ab-sep">·</span>
            <span class="ab-main">{corpusNotice}</span>
            <button type="button" class="ab-btn" onClick={() => setCorpusNotice(null)} aria-label="Dismiss corpus notice">
              Dismiss
            </button>
          </div>
        )}

        {/* Explicit Retryable Event-404 Banner (NEVER silently shows fake 0 carts/messages when events HTTP fails!) */}
        {!state.cinema && frame && eventsUnavailable && (
          <div class="obs-events-unavail-banner" role="alert">
            <b>Event data unavailable</b>
            <span>{eventsLoadError || `Day ${frame.day} events could not be loaded. Snapshot score remains intact; event-derived counts are suppressed (…).`}</span>
            <button type="button" class="ab-btn primary" onClick={retryCurrentDay}>
              Retry
            </button>
          </div>
        )}

        {/* Pixel-Synced Full-Screen Draggable Curtain Overlay (Sprint 5 §2.2) */}
        {state.splitCompare && (
          <CurtainOverlay
            ratio={splitRatio}
            curtainRef={curtainOverlayRef}
            onRatioChange={(next) => {
              const r = clampCurtainRatio(next);
              const sc = sceneRef.current as (MountedObservatoryScene & {
                setCurtainSplit?: (enabled: boolean, xRatio01: number, rightViewSpec?: InfoView) => void;
              }) | null;
              sc?.setCurtainSplit?.(true, r);
              patchState({ splitRatio: r });
            }}
            onDragRatio={(liveRatio) => {
              const r = clampCurtainRatio(liveRatio);
              const sc = sceneRef.current as (MountedObservatoryScene & {
                setCurtainSplitLive?: (ratio01: number) => void;
                setCurtainSplit?: (enabled: boolean, xRatio01: number, rightViewSpec?: InfoView) => void;
              }) | null;
              curtainDraggingRef.current = true;
              try {
                if (sc?.setCurtainSplitLive) sc.setCurtainSplitLive(r);
                else sc?.setCurtainSplit?.(true, r);
              } finally {
                curtainDraggingRef.current = false;
              }
            }}
            onCommitRatio={(finalRatio) => {
              const r = clampCurtainRatio(finalRatio);
              const sc = sceneRef.current as (MountedObservatoryScene & {
                setCurtainSplit?: (enabled: boolean, xRatio01: number, rightViewSpec?: InfoView) => void;
              }) | null;
              sc?.setCurtainSplit?.(true, r);
              patchState({ splitRatio: r });
            }}
            leftLabel={splitTags.left}
            rightLabel={splitTags.right}
            act2={effectiveAfterlifeDay != null}
            act2Day={effectiveAfterlifeDay}
            activeRightView={state.view}
            onSelectRightView={(lid) => selectLens(lid)}
            onExit={() => {
              const sc = sceneRef.current as (MountedObservatoryScene & {
                setCurtainSplit?: (enabled: boolean, xRatio01: number, rightViewSpec?: InfoView) => void;
              }) | null;
              sc?.setCurtainSplit?.(false, 0.5);
              patchState({ splitCompare: false });
            }}
            cinemaMode={state.cinema || cinemaRenderActive || screen === "watch"}
            hairline={cinemaCurtainHairline || screen === "watch"}
            showLabels={!cinemaRenderActive && hubSection === null && screen !== "watch"}
          />
        )}

        {/* Deterministic 4K Storyboard Broadcast Title Cards & Sunrise Brand Intro/Outro/Watermark */}
        <CinemaTitleLayer cards={cinemaTitleCards} />
        {(cinemaBrandOverlay.intro || cinemaBrandOverlay.outro || cinemaBrandOverlay.watermark) && (
          <CinemaBrandOverlay brand={cinemaBrandOverlay} />
        )}

        {/* Day-100 Ceremony when in cinema render mode (HUD unmounted; Opus #206 #3 no-blur scrim + >=44px heading / >=18px sub) */}
        {cinemaRenderActive && lastThoughtState && (
          <div
            class="eridu-last-thought"
            role="dialog"
            aria-label="Day 100 · the last thought"
            style="position:fixed;left:0;right:0;top:50%;transform:translateY(-50%);padding:52px 64px;background:linear-gradient(to bottom,rgba(10,11,15,0) 0%,rgba(10,11,15,0.35) 26%,rgba(10,11,15,0.38) 74%,rgba(10,11,15,0) 100%);text-align:center;pointer-events:none;z-index:74;color:#fbf6ec;text-shadow:0 1px 2px rgba(0,0,0,0.92),0 2px 16px rgba(0,0,0,0.62);"
          >
            <h2 style="margin:0;font:500 50px/1.15 var(--font-serif,Newsreader,serif);letter-spacing:0.03em;color:#fbf6ec;">
              Day {lastThoughtState.day} · the last thought.
            </h2>
            <p style="margin:12px auto 0;max-width:780px;font:500 20px/1.45 var(--font-sans,system-ui);color:rgba(251,246,236,0.94);">
              {lastThoughtState.hasContinuation
                ? `${lastThoughtState.agentCount} minds go quiet. ${fmtStat(lastThoughtState.totalPolicies)} ${lastThoughtState.totalPolicies === 1 ? "program" : "programs"} they wrote ${lastThoughtState.totalPolicies === 1 ? "keeps" : "keep"} running.`
                : `${lastThoughtState.agentCount} minds go quiet. Their ${fmtStat(lastThoughtState.totalPolicies)} ${lastThoughtState.totalPolicies === 1 ? "program remains" : "programs remain"}.`}
            </p>
          </div>
        )}

        {/* Isolated 30Hz Projected District Nameplates & Live Overhead Speech Bubbles (ZERO PrototypeApp root re-renders!) */}
        {/* In Agents/Policies/Signals lenses, DOM seat medallions own all seat & landmark tags (§2.3, §2.4). */}
        <ProjectedOverlaysHost
          store={overlayStoreRef.current}
          showLabels={
            state.showLabels &&
            !outsideExplore &&
            !lastThoughtState &&
            state.view !== "agents" &&
            state.view !== "policies" &&
            state.view !== "signals" &&
            state.view !== "trade"
          }
          hideLegacyLandmarks={state.view !== "city"}
          showSpeechBubbles={
            state.showSpeechBubbles &&
            !outsideExplore &&
            !lastThoughtState &&
            state.view !== "policies" &&
            (state.view !== "agents" ||
              (((state.stageFlows?.mask ?? DEFAULT_STAGE_FLOW_CONFIG.mask) & StageFlowFlag.MESSAGES_BOARD) !== 0))
          }
          labelLiftPx={state.view === "agents" ? 64 : 0}
          cinema={state.cinema || outsideExplore || lastThoughtState !== null}
          infoOpen={infoOpen}
          effectiveAfterlifeDay={effectiveAfterlifeDay}
          selectedSeat={state.selectedSeat}
          suppressUnselectedOverlays={Boolean(
            outsideExplore ||
            lastThoughtState ||
            state.selectedBuilding ||
            productionOpen ||
            runStudioOpen ||
            (telemetry?.detectedZoom ?? state.zoom) !== "street",
          )}
          suppressSelectedBubble={Boolean(state.selectedSeat && eastFolioTab === "messages")}
          suppressBubbleSeat={directorMode === "follow" && !state.selectedSeat && followTelemetry?.quote ? followedSeat : null}
          vw={vw}
          vh={vh}
          hudSafeOpts={hudSafeOpts}
          policyCountBySeat={policyCountBySeat}
          frame={frame}
          liveSeatTags={liveSeatTags}
          levelPreviewOverride={state.levelPreviewOverride ?? null}
          onJumpToSeat={jumpToSeat}
          onSelectCitadel={() => {
            if (!frame) return;
            setLivingEntity(null);
            setVessel(null);
            const lvl = resolveRecordedCastleLevel(frame);
            const anchor = sceneRef.current?.getCastleAnchor?.();
            patchState({
              selectedSeat: null,
              selectedCartId: null,
              selectedPolicyId: null,
              selectedBuilding: {
                id: "castle-core",
                kind: "castle",
                displayName: "Eridu Citadel",
                level: lvl,
                countRepresented: 1,
                totalRoleCount: 1,
                tierLabel: `L${lvl} · Eridu Citadel`,
                working: 1,
                starved: 0,
                idle: 0,
                worldPos: anchor ? [anchor.pos[0], anchor.pos[1], anchor.pos[2]] : [0, 0.44, 0],
                footprintRadius: anchor?.radius ?? 10,
              },
            });
          }}
          onDismissArcCallout={() => sceneRef.current?.clearPinnedOverlayArc()}
        />
      </div>

      {/* Honest Error Recovery Card (NEVER silently replaces a broken real run with synthetic!) */}
      {loadError && screen !== "research" && (
        <div class="obs-error-card" role="alert">
          <h3>Could not load recorded simulation</h3>
          <p>
            Requested run <code>{loadError.runId}</code> (Day <code>{loadError.day}</code>) failed to load: {loadError.message}
          </p>
          <p>Real runs are never silently substituted with synthetic benchmarks.</p>
          <div class="obs-error-actions">
            <button type="button" class="primary" onClick={retryCurrentDay}>
              Retry
            </button>
            <button type="button" onClick={openArchiveModal}>
              Open Archive
            </button>
          </div>
        </div>
      )}
      {error && screen !== "research" && !loadError && <div class="obs-error" role="alert">{error}</div>}

      {/* Photo / Showcase Mode: Whisper-subtle restore badge + Capture PNG (unmounted in offline 4K cinema mode!) */}
      {state.cinema && !cinemaRenderActive && (
        <div class="obs-cinema-bar" style="position:fixed;right:16px;bottom:14px;z-index:15;display:inline-flex;gap:8px;align-items:center;">
          <button
            type="button"
            class={`obs-cinema-exit subtle-pill${cinemaToastFaded ? " faded" : ""}`}
            style="position:static;"
            onClick={captureStill}
            title="Save clean PNG snapshot"
            aria-label="Capture PNG"
          >
            <span>Capture PNG</span>
          </button>
          <button
            type="button"
            class={`obs-cinema-exit subtle-pill${cinemaToastFaded ? " faded" : ""}`}
            style="position:static;"
            onClick={() => patchState({ cinema: false })}
            title="Restore UI (H, Tab, or Escape)"
            aria-label="Photo Mode · Press H to restore UI"
          >
            <svg viewBox="420 120 172 158" width="15" height="14" fill="currentColor" class="obs-cinema-ico" aria-hidden="true">
              <circle cx="505.14" cy="207.86" r="39.82" />
              <path fill-rule="evenodd" d="M480.5 194L477.5 199V202L476.5 203V207L476 207.5H466L465.1 207V206L463.5 204L461 201.6L456 198.8L428.9 188L432 187.3L456 191H465L469 189.6L472 186.6L474 188.5H475L476 189.5H477L479 191.5H480L480.5 192Z" />
              <path fill-rule="evenodd" d="M460 156.1L472 166.3L479 171.2L483 172.8L485 173L491 170.7L492.5 173V175L493.5 176V178L495.5 181L495 181.5H493L492 182.5H491L489 184.5H488L481.5 191L481 192.5L480 191.5H479L477 189.5L474 188.5L471.7 186L472.5 185L472.8 182L472.5 179L471.2 176L459.6 157Z" />
              <path fill-rule="evenodd" d="M505 126.4L506.6 135L506.7 140L507.5 143L508.6 155L510.7 164L511.6 166L514.5 169L519 170.5L519.4 171L519.5 172L518.5 173V175L516.5 178V180L516 180.5H512L511 179.5H499L498 180.5H495L493.5 178V176L492.5 175V173L491.5 172L492 170.3L496 169.1L498.2 167L500 162.7L502 153L504 132Z" />
              <path fill-rule="evenodd" d="M550.6 157L541.8 171L538.2 178L537.2 183L539.1 187L538 188.5H537L536 189.5H535L533 191.5L530 192.5L521 183.5H520L519 182.5H518L515.5 181L516.5 180V178L518.5 175V173L520 171L525 173H527L530 172L536 168L548 157.8L550 156.6Z" />
              <path fill-rule="evenodd" d="M581.5 188L561 195.8L553 199.5L548 202.6L545.8 205L545 207L544.6 214L544 214.5H540L539 213.5H535L533.5 212V202L532.5 201V198L529.5 193L532 191.5H533L535 189.5H536L539 187.6L541 189.5L544 190.8L553 191L568 189.2L578 187.4Z" />
              <rect x="476" y="263" width="59" height="12" rx="1" />
            </svg>
            <span><b>Photo Mode</b> · Press H to restore UI</span>
          </button>
        </div>
      )}

      {/* Minimal Game-UI HUD Overlay (cleanly UNMOUNTED during 4K cinema renders · Opus R1 §4.3!) */}
      {!state.cinema && !cinemaRenderActive && (
        <div class="obs-hud" data-citadel-level={frame ? resolveRecordedCastleLevel(frame, state.levelPreviewOverride) : undefined}>
          {!lastThoughtState && platformOf(screen) !== "research" && <header class="room-bar" data-room-mode={screen === "explore" && explorerMode !== "world" ? explorerMode : "world"} ref={roomBar}
            onKeyDown={e => {
              if (roomMenuOpen && e.key === "Escape") {
                e.stopPropagation();
                setRoomMenuOpen(false);
                roomBar.current?.querySelector<HTMLButtonElement>(".room-menu-toggle")?.focus();
              }
            }}
            onFocusOut={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setRoomMenuOpen(false); }}>
            <div class="room-bar-inner">
              <a class="room-logo" href={screenHref("home")} aria-label="Open ERiDU home"><OpenEriduWordmark height={40} idPrefix="room"/></a>
              <button class="room-menu-toggle" aria-expanded={roomMenuOpen} aria-controls="room-actions"
                onClick={() => setRoomMenuOpen(!roomMenuOpen)}>{roomMenuOpen ? "Close" : "Menu"}</button>
              <div class="room-actions" id="room-actions" data-open={roomMenuOpen}
                onClick={e => { if ((e.target as Element).closest("a, button")) setRoomMenuOpen(false); }}>
                <ScreenSwitcher screen={screen} navigate={navigate}/>
                {!(screen === "explore" && explorerMode !== "world") && (
                  <div class="room-tools">
                    <button title="Toggle sound" aria-pressed={audioEnabled} onClick={handleToggleAudio}>Sound {audioEnabled?"on":"off"}</button>
                    <button aria-expanded={railMenu==="settings"} onClick={()=>setRailMenu(m=>m==="settings"?"none":"settings")}>Settings</button>
                  </div>
                )}
              </div>
              <button class="room-theme" onClick={toggleTheme} aria-label={theme==="dark"?"Use light theme":"Use dark theme"} title={theme==="dark"?"Use light theme":"Use dark theme"}><ThemeIcon isDark={theme==="dark"}/></button>
            </div>
          </header>}

          {/* Branded ERiDU Explorer Hub when opened without ?run= or ?mode= */}
          {screen === "explore" && explorerMode === "hub" && !lastThoughtState && (
            <ExplorerHub
              runs={hubRuns}
              theme={theme}
              onOpenWorld={(runId) => {
                const match = runs.find((r) => r.id === runId || r.name === runId);
                enterWorldMode(match?.name ?? runId);
                openCityWithOptions(runId);
              }}
              onBrowseArchive={() => openArchiveModal()}
              onLaunchResearchExplorer={(findingId) => launchResearchExplorer(findingId)}
            />
          )}

          {/* Guided 3D Research Explorer when opened at ?mode=research */}
          {screen === "explore" && explorerMode === "research" && !lastThoughtState && (
            <div class="eh-research-shell" data-theme={theme}>
              <Suspense fallback={<div class="eh-research-loading" role="status" aria-live="polite" />}>
                <LazyResearchExplorerView
                  initialFindingId={researchFindingId ?? undefined}
                  onBackToHub={openExplorerHub}
                  onDiveToExplore={(target) => {
                    enterWorldMode(target.runId, { day: target.day, lens: target.lens });
                    openCityWithOptions(target.runId, {
                      day: target.day,
                      lens: target.lens,
                    });
                  }}
                />
              </Suspense>
            </div>
          )}

          {/* Persistent City Tier Preview Truth Banner (Sprint 8 Law 3 · never rewrites recorded history) */}
          {!state.cinema && !outsideExplore && frame && (
            <PreviewBanner
              previewTier={state.levelPreviewOverride}
              recordedTier={resolveRecordedCityTier(frame)}
              onReturn={() => selectLevelPreview(null)}
            />
          )}

          {/* Explore lenses and views */}
          {!outsideExplore && !lastThoughtState && !seatDirectoryOpen && !hubSection && (
            <ExpandingDock
              activeView={state.view}
              filterEnabled={state.view !== "city"}
              splitCompare={state.splitCompare}
              hubSection={hubSection}
              onOpenView={section => toggleHubSection(section)}
              onOpenFolio={(page) => openFolioPage(page ?? lastFolioPageRef.current)}
              onEconomy={() => openEconomyModal(effectiveAfterlifeDay ? "trends" : "overview")}
              onRunSpec={() => setInfoOpen(true)}
              findingsOpen={false}
              displayOpen={railMenu === "settings"}
              open={dockOpen}
              onOpenChange={(nextOpen) => {
                setDockOpen(nextOpen);
                if (nextOpen) {
                  setRailMenu("none");
                  setSeatDirectoryOpen(false);
                  setCameraMenu(false);
                  if (viewport.w < 900) {
                    setLegendFilter((lf) => ({ ...lf, legendOpen: false }));
                    setEast((e) => (e.mode ? { ...e, collapsed: true } : e));
                  }
                }
              }}
              theme={theme}
              onBackToHub={openExplorerHub}
              activeRunControl={{
                labId: activeRunEnriched?.labId ?? frame?.labId ?? "unknown",
                modelName: activeRunEnriched?.modelShort ?? activeRunEnriched?.modelName ?? frame?.modelName ?? frame?.displayTitle ?? frame?.runName ?? "Select city",
                agents: activeRunEnriched?.agents ?? frame?.agentCount ?? null,
                onClick: openArchiveModal,
                title: `Switch city or model (current: ${activeRunEnriched?.displayTitle ?? frame?.displayTitle ?? frame?.runName ?? "city"})`,
              }}
              hideCurtain={isLiveGameActive}
              extraTrigger={!state.cinema && !isLiveGameActive ? (
                <ProclamationScrolls frame={frame} onJumpSeat={jumpToSeat} onOpenScores={() => setScoresOpen(true)} onOpenSignals={() => patchState({ view: "signals" })} />
              ) : null}
              onSelectView={(v) => {
                setHubSection(null);
                setRailMenu("none");
                setSeatDirectoryOpen(false);
                selectLens(v);
              }}
              onToggleCustomFilter={() => {
                setHubSection(null);
                setRailMenu("none");
                setSeatDirectoryOpen(false);
                selectLens("custom");
              }}
              onToggleSplitCompare={toggleSplitCompare}
              onOpenCitizens={() => {
                setCameraMenu(false);
                if (viewport.w < 900) {
                  setEast((e) => (e.mode ? { ...e, collapsed: true } : e));
                }
                toggleHubSection("citizens", false);
              }}
              onOpenNetworks={() => toggleHubSection("messages", false)}
              onToggleFindings={openArchiveModal}
              onPrefetchCitizens={prefetchCitizensHub}
              onPrefetchNetworks={prefetchCitizensHub}

              onToggleDisplay={() => {
                setDockOpen(false);
                setHubSection(null);
                setSeatDirectoryOpen(false);
                setCameraMenu(false);
                setRailMenu((m) => {
                  const next = m === "settings" ? "none" : "settings";
                  if (next === "settings" && viewport.w < 900) {
                    setEast((e) => (e.mode ? { ...e, collapsed: true } : e));
                  }
                  return next;
                });
              }}
              onReturnHome={() => {
                setHubSection(null);
                setRailMenu("none");
                setSeatDirectoryOpen(false);
                setScoresOpen(false);
                setArchiveOpen(false);
                setLiveDockOpen(false);
                selectLens("city");
              }}
            />
          )}

          {seatDirectoryOpen && frame && !outsideExplore && !lastThoughtState && (
            <RosterGallery frame={frame} act2={effectiveAfterlifeDay != null} onClose={() => openFolioPage(null)}
              onChangeFolioPage={openFolioPage}
              onSelectSeat={seat => {
                openFolioPage(null);
                setEast(pickCitizensAgentEastState());
                jumpToSeat(seat);
              }}/>
          )}

          {/* West Governor Roster Rail (Agents lens · Track A fills in ui/agents-roster-sidebar.tsx) */}
          {state.view === "agents" && !outsideExplore && !lastThoughtState && folioPage === null && (
            <AgentsRosterSidebar
              frame={frame}
              act2={effectiveAfterlifeDay != null}
              selectedSeat={state.selectedSeat}
              onSelectSeat={(seat) => {
                setEast(pickCitizensAgentEastState());
                jumpToSeat(seat);
              }}
              onOpenCitizensGrid={() => openFolioPage("citizens")}
              stageFlows={state.stageFlows ?? DEFAULT_STAGE_FLOW_CONFIG}
              onChangeStageFlows={(next) => patchState({ stageFlows: next })}
              theme={theme}
              readout={frame && viewport.w >= 900 ? (
                <ObservabilityLensPanel
                  frame={frame}
                  lens="agents"
                  curtainActive={state.splitCompare}
                  act2={effectiveAfterlifeDay != null}
                  defaultOpen={false}
                  onToggleCurtain={isLiveGameActive ? undefined : toggleObservabilityCurtain}
                />
              ) : null}
            />
          )}

          {/* Unified Settings panel (Look first, anchored top-right) */}
          {(railMenu === "display" || railMenu === "settings") && (() => {
            const cStats = getGameCacheStats();
            void cacheResetTick;
            const cacheSummary = `Cached ${cStats.writes} · Hits ${cStats.l3MemoryHits + cStats.l2IndexedDbHits + cStats.l1ServerHits}`;
            return (
              <DisplaySettings
                mode="settings"
                state={state}
                patch={patchState}
                saved={displaySaved}
                canvas={canvasRef.current}
                weather={weather}
                setWeather={setWeather}
                getFps={() => liveFpsRef.current}
                close={() => setRailMenu("none")}
                extras={{
                  theme,
                  onToggleTheme: toggleTheme,
                  audioEnabled,
                  onToggleAudio: handleToggleAudio,
                  musicVolume,
                  onMusicVolumeChange: (v) => {
                    soundscape.setVolume(v);
                    setMusicVolume(soundscape.getVolume());
                  },
                  ambienceVolume,
                  onAmbienceVolumeChange: (v) => {
                    const clamped = Math.max(0, Math.min(1, v));
                    coastalAmbienceSfx.setVolume(clamped);
                    setAmbientSfxVolume(clamped);
                    setAmbienceVolume(clamped);
                  },
                  clickSfxEnabled,
                  onToggleClickSfx: () => {
                    const next = !clickSfxEnabled;
                    setClickSfxEnabled(next);
                    setClickSfxMuted(!next);
                  },
                  autoCamera,
                  onToggleAutoCamera: handleToggleAutoCamera,
                  chronicleDetail,
                  onChronicleDetailChange: setChronicleDetail,
                  onResetOverview: () => triggerShowcaseCameraPreset("overview"),
                  onOpenCleanFrame: () => patchState({ cinema: true }),
                  onOpenShortcuts: () => setHelpOpen(true),
                  onCaptureStill: captureStill,
                  onOpenStudio: () => navigate("studio"),
                  cacheSummary,
                  onClearCache: () => {
                    clearResearchDayCache();
                    setCacheResetTick((t) => t + 1);
                  },
                }}
              />
            );
          })()}

          {/* East-Sheet Conversations Rail (Agents lens All-agents expanded · never overlaps South timeline scrubber!) */}
          {state.view === "agents" && east.mode === "all" && !east.collapsed && !outsideExplore && !lastThoughtState && hubSection === null && (() => {
            const lastAg = lastSelectedSeat ? frame?.agents.find((a) => a.seat === lastSelectedSeat) ?? null : null;
            const lastAgentInfo: EastScopeAgentInfo | null = lastAg
              ? {
                  seat: lastAg.seat,
                  index: lastAg.index,
                  nickname: frameIdentityMap.get(lastAg.seat)?.nickname ?? lastAg.displayName,
                }
              : null;
            const collapseRail = () => {
              setHighlightedMessageId(null);
              setSelectedMessageId(null);
              setEast((e) => ({ ...e, collapsed: true }));
            };
            return (
              <ConversationRail
                frame={frame}
                selectedSeat={null}
                lastAgent={lastAgentInfo}
                onSwitchToAgent={
                  lastAg
                    ? () => {
                        setHighlightedMessageId(null);
                        setSelectedMessageId(null);
                        jumpToSeat(lastAg.seat, "talk");
                      }
                    : undefined
                }
                onSelectSeat={(seat) => {
                  if (seat) {
                    setHighlightedMessageId(null);
                    setSelectedMessageId(null);
                    jumpToSeat(seat, "talk");
                  }
                }}
                highlightedMessageId={highlightedMessageId}
                selectedMessageId={selectedMessageId}
                onHoverMessage={setHighlightedMessageId}
                onSelectMessage={(msg: AgentChatMessage | null) => {
                  setSelectedMessageId(msg?.id ?? null);
                }}
                mapMessagesVisible={
                  (((state.stageFlows?.mask ?? DEFAULT_STAGE_FLOW_CONFIG.mask) & StageFlowFlag.MESSAGES_BOARD) !== 0)
                }
                onShowMapMessages={() => {
                  const cur = state.stageFlows ?? DEFAULT_STAGE_FLOW_CONFIG;
                  patchState({
                    stageFlows: {
                      ...cur,
                      mask: cur.mask | StageFlowFlag.MESSAGES_BOARD,
                    },
                  });
                }}
                onCollapse={collapseRail}
                onClose={collapseRail}
                theme={theme}
              />
            );
          })()}

          {/* Collapsed East Tab (32px top-right: "Conversations 252" or "[crest] Ruby · 34") */}
          {!outsideExplore &&
            !lastThoughtState &&
            hubSection === null &&
            !vessel &&
            !studyOpen &&
            !cameraMenu &&
            !state.selectedBuilding &&
            !state.selectedCartId &&
            east.collapsed &&
            ((east.mode === "all" && state.view === "agents") || (east.mode === "agent" && selectedAgent != null)) &&
            (() => {
              const totalMsgs = frame?.messages?.length ?? 0;
              const agentMsgCount =
                selectedAgent && frame
                  ? (frame.messages ?? []).filter(
                      (m) => m.from === selectedAgent.seat || m.to.includes(selectedAgent.seat) || m.broadcast,
                    ).length
                  : null;
              const agentInfo: EastScopeAgentInfo | null = selectedAgent
                ? {
                    seat: selectedAgent.seat,
                    index: selectedAgent.index,
                    nickname: frameIdentityMap.get(selectedAgent.seat)?.nickname ?? selectedAgent.displayName,
                    count: state.view === "agents" ? agentMsgCount : state.view === "policies" ? selectedAgent.policyCount : null,
                  }
                : null;
              return (
                <EastTab
                  mode={east.mode === "agent" && selectedAgent ? "agent" : "all"}
                  agent={agentInfo}
                  totalMessages={totalMsgs}
                  onExpand={() => {
                    setEast((e) => ({ ...e, collapsed: false }));
                    if (viewport.w < 900) {
                      setDockOpen(false);
                      setRailMenu("none");
                      setSeatDirectoryOpen(false);
                    }
                  }}
                  theme={theme}
                />
              );
            })()}

          {/* Right-Anchored Strategy Command Dossier over Live 3D City (inspector "Full folio"; Track A folds it into FolioFrame) */}
          {hubSection !== null && frame && (
            <CivilizationHubWithWake
              frame={frame}
              prevFrame={prevFollowFrame}
              activeSection={hubSection}
              selectedSeat={state.selectedSeat}
              initialOpenChats={hubOpenChats}
              cartFilter={activeCartFilter}
              theme={theme}
              runBase={state.sourceId}
              privateMode={runnerCaps.privateMode}
              onJumpDay={(d) => {
                setFollowingLive(false);
                setAfterlifeDay(null);
                patchState({ day: d, playing: false });
              }}
              onToggleTheme={toggleTheme}
              onChangeFolioPage={openFolioPage}
              onCartFilter={(f) => patchState({ cartFilter: f })}
              onChangeSection={(s) => {
                setHubOpenChats(false);
                if (s === "citizens") toggleHubSection("citizens");
                else setHubSection(s);
              }}
              onSelectSeat={(seat) => patchState({ selectedSeat: seat, selectedBuilding: null, selectedCartId: null })}
              onPreviewFocusSeat={(seat: string) => {
                const sc = sceneRef.current as (MountedObservatoryScene & {
                  setFocusSeats?: (seats: ReadonlySet<string> | null, dim?: number) => void;
                  resolveAnchor?: (name: { seat: string }) => { pos: [number, number, number]; radius: number } | null;
                }) | null;
                sc?.setFocusSeats?.(new Set([seat]), 0.2);
                const anchor = sc?.resolveAnchor?.({ seat }) ?? sc?.getSeatAnchor?.(seat);
                if (anchor && sc?.directShot) {
                  void sc.directShot({
                    target: [anchor.pos[0], Math.max(4, anchor.pos[1] + 4), anchor.pos[2]],
                    distance: Math.max(76, Math.min(118, anchor.radius * 4.5)),
                    yawDeg: 34,
                    pitchDeg: 30,
                    durationMs: 900,
                    ease: "glide",
                  });
                } else {
                  sc?.focusSeat(seat);
                }
              }}
              activeCausalSlice={activeCausalSlice}
              onCausalFilter3D={(slice: { seat: string; kind: "wake" | "policies" | "carts" | "outcome" } | null) => {
                setActiveCausalSlice(slice);
                const sc = sceneRef.current as (MountedObservatoryScene & {
                  setFocusSeats?: (seats: ReadonlySet<string> | null, dim?: number) => void;
                }) | null;
                if (!slice) {
                  sc?.setFocusSeats?.(null);
                  return;
                }
                sc?.setFocusSeats?.(new Set([slice.seat]), 0.15);
                if (slice.kind === "carts") selectLens("trade");
                else if (slice.kind === "policies") selectLens("policies");
                else if (slice.kind === "wake") selectLens("awake");
                else if (slice.kind === "outcome") selectLens("score");
              }}
              onFocusIn3D={(seat) => {
                setHubSection(null);
                patchState({ selectedSeat: seat, selectedBuilding: null, selectedCartId: null });
                sceneRef.current?.focusSeat(seat);
              }}
              onFollowIn3D={followSeatIn3D}
              followingSeat={directorMode === "follow" ? followedSeat : null}
              onClose={() => {
                setHubSection(null);
                setHubOpenChats(false);
                setActiveCausalSlice(null);
                const sc = sceneRef.current as (MountedObservatoryScene & {
                  setFocusSeats?: (seats: ReadonlySet<string> | null, dim?: number) => void;
                }) | null;
                sc?.setFocusSeats?.(null);
              }}
            />
          )}

          {/* Slim Anchored ERiDU v11 Run Spec & Provenance Popover (hotkey I) */}
          {infoOpen && frame && (
            <SettlementInfoPopover
              frame={frame}
              activeRun={activeRunEnriched}
              timeline={timeline}
              afterlifeSeries={afterlifeSeries}
              afterlifeUnavailable={activeAfterlifeUnavailable}
              currentUrl={currentCanonicalUrl}
              railLeftOffset={216}

              onOpenArchive={openArchiveModal}
              onClose={() => setInfoOpen(false)}
            />
          )}

          {/* Celebratory Brass Toast Banner (Peak-End Rule: suppressed in Stage views) */}
          {brassToast && !state.cinema && state.view !== "agents" && state.view !== "policies" && (
            <div
              key={brassToast.key}
              class="obs-toast-brass"
              role="status"
              aria-live="polite"
              style={brassToast.accentHex ? `--toast-accent:${brassToast.accentHex}` : undefined}
            >
              <span class="obs-toast-pip" aria-hidden="true" />
              <div class="obs-toast-body">
                <small>{brassToast.eyebrow}</small>
                <b>{brassToast.title}</b>
                {brassToast.detail && <span>{brassToast.detail}</span>}
              </div>
            </div>
          )}

          {/* City Craft drawer (studio/city-craft-panel.tsx, Track C) */}
          {craftOpen && hubSection === null && !scoresOpen && !archiveOpen && rightInspectorKind === "none" && frame && (
            <CityCraftPanel
              frame={frame}
              sourceId={state.sourceId}
              roadAppearance={state.roadAppearance}
              levelPreviewOverride={state.levelPreviewOverride}
              soundFeedback={state.soundFeedback}
              onToggleAudio={handleToggleAudio}
              onClose={() => setCraftOpen(false)}
              onSelectLevelPreview={selectLevelPreview}
              onSelectRoadAppearance={selectRoadAppearance}
              onLaunchClassicMaxedCity={launchClassicMaxedCity}
            />
          )}

          {/* Share the current view */}
          {shareOpen && frame && (() => {
            const sub = frame.submission ?? null;
            const isSelfReported = sub?.verifiedStatus === "self_reported";
            const isVerifiedCustom = sub?.verifiedStatus === "verified_custom_mod";
            const isVerifiedVanilla = sub?.verifiedStatus === "verified_vanilla";
            const badgeText = isVerifiedVanilla
              ? "✓ Verified vanilla"
              : isVerifiedCustom
                ? "✓ Verified custom mod"
                : isSelfReported
                  ? "◇ Self-reported (LLM)"
                  : frame.isSynthetic
                    ? "Synthetic benchmark"
                    : "Recorded observatory run";
            const badgeTitle = isVerifiedVanilla
              ? "Full deterministic replay verified"
              : isVerifiedCustom
                ? "Replayed with declared mods & rules hash"
                : isSelfReported
                  ? "Integrity & ArchCode recompiled; live LLM run not replayed"
                  : "Recorded ERiDU observatory benchmark";
            const badgeCls = isVerifiedVanilla ? "vanilla" : isVerifiedCustom ? "custom" : "official";
            const selfReportedStyle = isSelfReported
              ? "background:rgba(217,119,6,0.18);border:1px solid rgba(245,158,11,0.48);color:#fcd34d;"
              : undefined;
            const shaPreview = sub?.bundleSha256 ?? frame.rulesSha ?? null;
            return (
              <div class="obs-share-popover" role="dialog" aria-label="Share and cite">
                <header class="obs-share-head">
                  <div>
                    <span class="obs-share-eyebrow">Open ERiDU · Share &amp; cite</span>
                    <h3>{screen === "watch" ? "Episode 1 · Chapter " + episode.context.chapter : sub?.title ?? activeRunEnriched?.displayTitle ?? frame.runName}</h3>
                  </div>
                  <button type="button" class="obs-x" onClick={() => setShareOpen(false)} aria-label="Close Share dialog">×</button>
                </header>

                <div class="obs-share-badges">
                  <span class={`obs-verify-badge ${badgeCls}`} style={selfReportedStyle} title={badgeTitle}>{badgeText}</span>
                  {sub?.author && <span class="obs-share-author">by <b>{sub.author}</b></span>}
                  {shaPreview && <code class="obs-share-sha" title={shaPreview}>SHA {shaPreview.slice(0, 12)}</code>}
                </div>
                {sub && <p class="obs-share-tagline" style="font-size:11.5px;opacity:0.9;">{badgeTitle}</p>}

                {(() => {
                  const subExt = sub as (typeof sub & {
                    modSpecs?: Record<string, { growthFactor?: number; towerValueFactor?: number; act2UpkeepFactor?: number; summary?: string }>;
                  }) | null;
                  const specs = subExt?.modSpecs;
                  if (!specs || Object.keys(specs).length === 0) return null;
                  return (
                    <div class="obs-sky-licensees" style="gap:4px;">
                      <span style="font-weight:700;color:#e2b466;">Declared custom mod rules</span>
                      {Object.entries(specs).map(([modId, spec]) => (
                        <div key={modId} style="font-size:11px;line-height:1.4;color:#dfd3c2;">
                          <b>{modId}</b>{spec?.summary ? ` · ${spec.summary}` : ""}
                        </div>
                      ))}
                    </div>
                  );
                })()}

                {sub?.tagline && <p class="obs-share-tagline">{sub.tagline}</p>}

                <div class="obs-share-studio-box">
                  <span class="obs-share-lbl">Studio card and citation</span>
                  <button
                    type="button"
                    class="obs-share-studio-btn primary is-full"
                    disabled={studioCardBusy}
                    onClick={captureStill}
                    title="Download branded ERiDU Studio Card PNG with live model, day, score & Act II multiplier"
                  >
                    <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
                      <path d="M8 2.2v7.4M5 6.8L8 9.8l3-3M2.5 12.6h11" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" />
                    </svg>
                    <span>{studioCardBusy ? "Rendering card…" : "Download studio card (PNG)"}</span>
                  </button>
                  <div class="obs-share-studio-row is-pair">
                    <button
                      type="button"
                      class="obs-share-studio-btn"
                      onClick={copyShareSummary}
                      title="Copy ready-to-paste X / YouTube / educator summary with model score & permalink"
                    >
                      <span>{summaryCopied ? "Summary copied ✓" : "Copy summary"}</span>
                    </button>
                    <button
                      type="button"
                      class="obs-share-studio-btn"
                      onClick={copyShareBibtex}
                      title="Copy academic BibTeX citation with active run, model, seed, rules SHA & score provenance"
                    >
                      <span>{bibtexCopied ? "Citation copied ✓" : "Copy citation (BibTeX)"}</span>
                    </button>
                  </div>
                </div>

                <div class="obs-share-link-box">
                  <label class="obs-share-lbl" for="obs-share-url-input">{screen === "watch" ? "Link to this moment" : "Link to this view"}</label>
                  <div class="obs-share-url-row">
                    <input
                      id="obs-share-url-input"
                      type="text"
                      readOnly
                      class="obs-share-url-input"
                      value={framedLink}
                      onFocus={(e) => (e.currentTarget as HTMLInputElement).select()}
                    />
                    <button type="button" class="obs-share-copy-btn" onClick={copySharePermalink}>
                      {shareCopied ? "Copied ✓" : "Copy link"}
                    </button>
                  </div>
                </div>

                <div class={`obs-share-pr-box${sharePrOpen ? " is-open" : ""}`}>
                  <button
                    type="button"
                    class="obs-share-pr-toggle"
                    aria-expanded={sharePrOpen}
                    onClick={() => setSharePrOpen((v) => !v)}
                  >
                    <span class="obs-share-pr-title">Contribute a city via PR</span>
                    <span class="obs-share-pr-meta">3 steps · CI-verified</span>
                    <span class="obs-share-pr-caret" aria-hidden="true">{sharePrOpen ? "▴" : "▾"}</span>
                  </button>
                  {sharePrOpen && (
                    <ol class="obs-share-pr-steps">
                      <li><code>python -m openeridu.cli run --agents 10 --days 100 --slug my-city</code></li>
                      <li><code>python tools/verify_submission.py submissions/my-city</code></li>
                      <li><code>git checkout -b city/my-city &amp;&amp; git add submissions/my-city &amp;&amp; git commit -m "Add my-city" &amp;&amp; gh pr create</code></li>
                    </ol>
                  )}
                </div>
              </div>
            );
          })()}

          {frame && !frame.isSynthetic && effectiveAfterlifeDay == null && (studyOpen || cameraMenu) && (
            <CityStudy key={frame.sourceId} scene={sceneRef.current} frame={frame} view={state.view} preset={activeCameraPreset}
              atmosphere={state.atmospherePreset ?? "golden_hour"} open={studyOpen} identities={frameIdentityMap}
              hidden={hubSection !== null || scoresOpen || archiveOpen || shareOpen || craftOpen ||
                productionOpen || helpOpen || rightInspectorKind !== "none" || storyActive || state.splitCompare}
              cameraMenu={cameraMenu} setCameraMenu={setCameraMenu}
              setOpen={setStudyOpen} patch={patchState}
              focus={jumpToSeat} inspect={inspectPolicy}
              camera={(p) => { stopWelcomeTour(); triggerShowcaseCameraPreset(p,true); }}
              activeTrips={() => window.__ERIDU_PROTO__?.getActiveCarts?.() ?? []}
            />
          )}
          {/* Right Contextual Inspector (hidden while full-screen Folio is open!) */}
          {!outsideExplore && folioPage === null && ((livingEntity || selectedCartResolved) && frame ? (
            <ShipmentInspectorHost
              livingEntity={livingEntity}
              cart={selectedCartResolved?.cart ?? null}
              status={selectedCartResolved?.status}
              dayCaptured={selectedCartResolved?.dayCaptured}
              frame={frame}
              scene={sceneRef.current}
              ready={(state.view === "city" || state.view === "trade") && !state.splitCompare && !state.playing}
              levelPreviewOverride={state.levelPreviewOverride ?? null}
              onPrepare={() => patchState({ view: state.view === "trade" ? "trade" : "city", playing: false, splitCompare: false })}
              onJumpSeat={jumpToSeat}
              onInspectPolicy={inspectPolicy}
              onLocateSite={handleLocateSite}
              onLocateWorldPos={(pos, radius = 18) => {
                stopWelcomeTour();
                setModeClean("free");
                setSkylineActive(false);
                setActiveCameraPreset(null);
                const fb = (sceneRef.current as { focusBuilding?: (p: [number, number, number], r?: number) => void } | null)?.focusBuilding;
                fb?.([pos[0], pos[1], pos[2]], radius);
              }}
              onSelectTrip={(tripId) => {
                setVessel(null);
                patchState({ selectedCartId: tripId });
              }}
              onOpenTradeLens={() => patchState({ view: "trade" })}
              onOpenPoliciesLens={() => patchState({ view: "policies" })}
              onOpenSignalsLens={() => patchState({ view: "signals" })}
              onOpenScores={() => openFolioPage("economy")}
              onPreviewLevel={(lvl) => selectLevelPreview(lvl)}
              onCloseLiving={() => { setLivingEntity(null); setVessel(null); }}
              onCloseCart={() => { setLivingEntity(null); patchState({ selectedCartId: null }); }}
            />
          ) : vessel && frame ? (
            <aside class="obs-inspector cart-only" aria-label="River vessel">
              <header class="obs-card-head">
                <h3>Merchant vessel {vessel.id+1}</h3>
                <button class="obs-x" type="button" aria-label="Clear vessel" onClick={()=>setVessel(null)}>×</button>
              </header>
              <div class="vessel-log">
                <JourneyButton key={vessel.id} scene={sceneRef.current} id={"barge/"+vessel.id}
                  ready={!state.playing} onPrepare={()=>patchState({playing:false})} />
                <small>River traffic · {vessel.state}. The boat illustrates harbor activity on this day.</small>
                {(()=>{
                  const trip=frame.carts.find(c=>c.id===vessel.tripId);
                  return trip ? <button class="shipment-sender" type="button" onClick={()=>{
                    setVessel(null);patchState({selectedCartId:trip.id});
                  }}>Open linked transfer · {trip.qty} {trip.good}</button> :
                  <small>No recorded transfer linked to this vessel.</small>;
                })()}
              </div>
            </aside>
          ) : state.selectedBuilding && frame ? (
            <BuildingInspectorCard
              building={state.selectedBuilding}
              frame={frame}
              afterlifeSeries={validAfterlifeSeries}
              cinema={state.cinema}
              levelPreviewOverride={state.levelPreviewOverride ?? null}
              onPreviewLevel={(lvl) => selectLevelPreview(lvl)}
              onFocusBuilding={focusSelectedBuilding}
              onJumpSeat={jumpToSeat}
              onInspectPolicy={inspectPolicy}
              onOpenSettlementInfo={() => setInfoOpen(true)}
              onOpenAchievements={() => openFolioPage("achievements")}
              onOpenCityCraft={() => { patchState({ selectedBuilding: null }); setCraftOpen(true); }}
              onClose={() => patchState({ selectedBuilding: null })}
            />
          ) : selectedAgent && frame && !east.collapsed ? (
            <AgentInspectorDrawer act2={effectiveAfterlifeDay != null}
              agent={selectedAgent}
              frame={frame}
              levelPreviewOverride={state.levelPreviewOverride ?? null}
              onPreviewLevel={(lvl) => selectLevelPreview(lvl)}
              initialTab={state.view === "policies" ? "policies" : characterInitialTab}
              focusMessageId={focusMessageId}
              selectedPolicyId={state.selectedPolicyId}
              onSelectPolicy={(id) => patchState({ selectedPolicyId: id })}
              onHoverPolicy={setHoveredPolicyId}
              onJumpSeat={jumpToSeat}
              onFocus={() => sceneRef.current?.focusSeat(selectedAgent.seat)}
              followCam={followAgentCam}
              onToggleFollowCam={() => {
                if (viewport.w < 900) { followSeatIn3D(selectedAgent.seat); return; }
                setFollowAgentCam((prev) => {
                  const next = !prev;
                  if (next) sceneRef.current?.focusSeat(selectedAgent.seat);
                  return next;
                });
              }}
              onOpenPlayerCard={(openChats) => {
                setRailMenu("none");
                setHubOpenChats(Boolean(openChats));
                setHubSection("citizens");
              }}
              runBase={state.sourceId}
              privateMode={runnerCaps.privateMode}
              onJumpDay={(d) => {
                setFollowingLive(false);
                setAfterlifeDay(null);
                patchState({ day: d, playing: false });
              }}
              onActiveTabChange={setEastFolioTab}
              inAgentsLens={state.view === "agents"}
              totalMessages={frame.messages?.length ?? 0}
              onSwitchToAllAgents={() => {
                setFocusMessageId(null);
                setHighlightedMessageId(null);
                setSelectedMessageId(null);
                setEast({ mode: "all", collapsed: false });
                patchState({ selectedSeat: null, selectedPolicyId: null, selectedBuilding: null, selectedCartId: null });
              }}
              onCollapse={() => setEast({ mode: "agent", collapsed: true })}
              onClose={() => {
                setEastFolioTab("activity");
                setFocusMessageId(null);
                setEast(state.view === "agents" ? { mode: "all", collapsed: true } : { mode: null, collapsed: false });
                patchState({ selectedSeat: null, selectedPolicyId: null, selectedBuilding: null, selectedCartId: null });
              }}
              liveGame={liveGameBridge}
            />
          ) : null)}

          {/* EX-1: Interactive 4-Beat "Why Policies Compound" Story Walkthrough (suppressed in Stage views) */}
          {storyActive && frame && state.view !== "agents" && state.view !== "policies" && (() => {
            const safeTotal = Math.max(1, frame.totalDays || 100);
            const totalCarts = frame.carts?.length ?? 0;
            const policyCarts = frame.carts?.filter((c) => c.by === "policy").length ?? 0;
            const storyCtx: StoryWalkthroughContext = {
              modelTitle: activeRunEnriched?.displayTitle ?? frame.displayTitle ?? frame.runName,
              agentCount: frame.agentCount,
              day: frame.day,
              totalDays: safeTotal,
              score: frame.score,
              totalPolicies: frame.totalPolicies,
              asleepCount: frame.asleepCount,
              policyCartSharePct: totalCarts > 0 ? (policyCarts / totalCarts) * 100 : null,
              hasAct2: (activeRunEnriched?.afterlifeLastDay ?? validAfterlifeSeries?.lastDay ?? 0) > safeTotal,
              isShowcaseCity: state.sourceId === CLASSIC_MAXED_CITY_ID || state.sourceId.startsWith("synthetic:max-"),
              act2Day: effectiveAfterlifeDay,
              act2ScoreText: machineDisplay.dayScoreText,
              act2MultText: machineDisplay.multVsD100Text,
              act2StallDay: validAfterlifeSeries?.stallVerified ? validAfterlifeSeries.lastDay : null,
            };
            return (
              <StoryWalkthroughCard
                active={storyActive}
                beatIndex={storyBeatIdx}
                autoAdvancing={storyAuto}
                context={storyCtx}
                productionOpen={productionOpen}
                theme={theme}
                onSelectBeat={(i) => selectStoryBeat(i, true)}
                onPrev={() => selectStoryBeat(storyBeatIdx - 1, true)}
                onNext={() => selectStoryBeat(storyBeatIdx + 1, true)}
                onToggleAuto={() => setStoryAuto((v) => !v)}
                onClose={closeStoryWalkthrough}
                onLoadRecordedAct2Run={loadRecordedAct2RunForStory}

                onOpenBrowseRuns={() => { setStoryActive(false); openArchiveModal(); }}
              />
            );
          })()}

          {helpOpen && (
            <KeyboardShortcutsModal open={helpOpen} onClose={() => setHelpOpen(false)} theme={theme}
              activeScope={screen === "watch" ? "watch" : seatDirectoryOpen ? "roster" : screen === "explore" ? "explore" : "global"} />
          )}

          {screen === "tutorial" && <Suspense fallback={null}><TutorialMode scene={sceneRef.current} frame={presented}
            ready={doorReady} state={state} patch={patchState} machineDay={setAfterlifeDay} sound={audioEnabled}
            navigate={navigate} atlas={showAtlas}
            watch={startWatchEpisode} showcase={enterShowcase}/></Suspense>}
          {(screen === "watch" || episode.retracting) && !loadError && <WatchRoom room={episode} navigate={navigate} atlas={showAtlas}
            series={validAfterlifeSeries} day={effectiveAfterlifeDay ?? frame?.day ?? 1}
            exploreCity={openCity} muted={!audioEnabled} toggleSound={handleToggleAudio} dark={theme === "dark"}
            sharing={shareOpen} available={!catalogSettled || !!featuredRun}/>}
          {screen === "explore" && !archiveOpen && !scoresOpen && !hubSection &&
            <ResumeEpisode room={episode} navigate={navigate}/>}
          {screen === "explore" && returnTo && !researchReturn && !archiveOpen && !scoresOpen && !lastThoughtState && (
            <div class="research-return" role="group" aria-label="Research">
              <a href={returnTo}><b>← Back to Research</b></a>
              <button type="button" aria-label="Dismiss" onClick={() => setReturnTo(null)}>×</button>
            </div>
          )}
          {screen === "explore" && researchReturn && !archiveOpen && !scoresOpen && !lastThoughtState && (
            <div class="research-return" role="group" aria-label="Research">
              <button type="button" title={researchReturn.label} onClick={() => {
                soundscape.playUiClick("tab");
                openResearchAt(researchReturn);
              }}>
                <b>← Return to Research</b>
                <span>· {researchReturn.label}</span>
              </button>
              <button type="button" aria-label="Dismiss" onClick={() => setResearchReturn(null)}>×</button>
            </div>
          )}
          {screen === "research" && <Suspense fallback={null}><LazyResearchScreen theme={theme}
            route={researchRoute} runs={runs} settled={catalogSettled} scene={sceneRef.current} presented={presented}
            error={loadError?.message ?? error ?? catalogError} retry={retryCurrentDay} reloadCatalog={()=>{setCatalogSettled(false);setCatalogRetryNonce(n=>n+1);}} load={inspectCity}
            openPlay={(city,from)=>{
              soundscape.playUiClick("dive-in");
              openCityWithOptions(city.runId,city);
              setResearchReturn(from);
            }}
            navigate={navigate} lens={state.view} setLens={selectLens}
            split={state.splitCompare} splitRatio={splitRatio} setCurtain={setResearchCurtain} setLightsOut={setResearchLightsOut}
            helpers={FINDINGS_MODAL_HELPERS} series={effectiveLoadedSeriesMap} failures={effectiveFailedAfterlifeMap}
          /></Suspense>}
          {(screen === "swarm" || (screen === "explore" && liveGameBridge != null)) && (
            <Suspense fallback={null}>
              <LazyLiveGameOverlay
                screen={screen === "swarm" ? "play" : screen}
                initialGameId={entry.game ?? detectedLiveGameId ?? null}
                seatNicknames={new Map(
                  (frame?.agents ?? []).map((a) => [a.seat, frameIdentityMap.get(a.seat)?.nickname ?? a.displayName]),
                )}
                rightInsetPx={eastSheetOpenNow && viewport.w >= 900 ? 384 : 16}
                onSelectSeat={(seat) => {
                  setEast(pickCitizensAgentEastState());
                  jumpToSeat(seat, "talk");
                }}
                onNavigateExplore={showAtlas}
                onClosePlay={() => navigate("explore")}
                onBridgeChange={setLiveGameBridge}
                onLiveDayCommitted={(runBase, day) => {
                  void refreshLiveRunState(runBase).then((refreshed) => {
                    if (refreshed?.summary?.length) {
                      setTimeline(mapSummaryRowsToTimelinePoints(refreshed.summary));
                    }
                  }).catch(() => {});
                  handleRefreshCatalog();
                  setFollowingLive(true);
                  patchState({ sourceId: runBase, day: Math.max(1, day), playing: false });
                }}
                onAct1Complete={() => {
                  sceneRef.current?.setInferenceState?.("shutting");
                }}
                onAct2Started={() => {
                  sceneRef.current?.setInferenceState?.("machine");
                }}
                onLiveSeatTagsChange={setLiveSeatTags}
              />
            </Suspense>
          )}
          {screen === "studio" && !state.cinema && <StudioRoom camera={sceneRef.current}
            onOpenRunPair={(runA, runB) => { openCity(runA); setSelectedRivalId(runs.find(r => r.name === runB || r.id === runB)?.id ?? null); setProductionOpen(true); }}
            shot={{ runId: frame?.sourceId, day: effectiveAfterlifeDay ?? frame?.day, era: effectiveAfterlifeDay == null ? "Act I" : "Act II",
              cityLabel: frame?.runName, atmosphere: state.atmospherePreset, lens: state.view, activeLens: state.view,
              selectedAgent: state.selectedSeat, selectedAgentLabel: state.selectedSeat ? agentName(state.selectedSeat) : null, cameraPreset: state.zoom }}
            playback={{
              playing: state.playing,
              speed: state.speed,
              day: effectiveAfterlifeDay ?? frame?.day ?? state.day,
              totalDays:
                effectiveAfterlifeDay != null
                  ? Math.max(400, afterlifeSeries?.lastDay ?? activeRunEnriched?.afterlifeLastDay ?? 400)
                  : (frame?.totalDays ?? story.day),
              onTogglePlay: togglePlayback,
              onSetSpeed: (sp) => patchState({ speed: sp }),
              onStepDay: (delta) => {
                if (effectiveAfterlifeDay != null) {
                  const maxA2 = Math.max(400, afterlifeSeries?.lastDay ?? activeRunEnriched?.afterlifeLastDay ?? 400);
                  const nextA2 = Math.max(101, Math.min(maxA2, effectiveAfterlifeDay + delta));
                  setAfterlifeDay(nextA2);
                  patchState({ playing: false });
                  return;
                }
                const total = Math.max(1, frame?.totalDays ?? state.day);
                const nextDay = Math.max(1, Math.min(total, state.day + delta));
                setAfterlifeDay(null);
                patchState({ day: nextDay, playing: false });
              },
              onReplayFromStart: replayFromStart,
            }}
            onToggleCleanFrame={() => patchState({ cinema: true })}
            onReturnToExplore={() => navigate("explore")}
            onOpenDirector={studioTool(() => { setModeClean("director"); if (!state.playing) togglePlayback(); })}
            onOpenCityCraft={studioTool(() => { patchState({ selectedSeat: null, selectedBuilding: null, selectedCartId: null }); setCraftOpen(true); })}
            onOpenPhotoMode={() => patchState({ cinema: true })} onOpenNewRun={studioTool(openNewRunStudio)}
            onJumpEpisodeChapter={(m, ch) => { navigate("watch"); if (m.number === story.number) episode.engine?.seekChapter(ch, 0); }}
            onOpenEvidence={t => { navigate("explore"); setAfterlifeDay(t.era === "act2" ? t.day : null); patchState({ day: Math.min(story.day, t.day), selectedSeat: t.seat ?? null }); selectLens(t.lens); }}
            onClose={shareOpen ? undefined : () => navigate("explore")}/>}

          {/* Wave 3: Alternate-Timeline Crossfade Veil & 2s Archival Title Card (§4e) */}
          {branchVeilUrl && (
            <img src={branchVeilUrl} alt="" class="eridu-branch-veil is-visible" aria-hidden="true" />
          )}
          {branchTitleCard && (
            <div
              class="eridu-branch-card"
              role="status"
              aria-live="polite"
              style={`--branch-accent:${branchTitleCard.accent}`}
            >
              <b>{branchTitleCard.title}</b>
              <span>{branchTitleCard.stats}</span>
            </div>
          )}

          {/* Wave 3: Day-100 "The Last Thought" Box-Less Serif Ceremony (§4a) */}
          {lastThoughtState && (
            <div
              class="eridu-last-thought"
              role="dialog"
              aria-label="Day 100 · the last thought"
              onClick={() => finishLastThoughtCeremony(true)}
            >
              <h2>Day {lastThoughtState.day} · the last thought.</h2>
              <p>
                {lastThoughtState.hasContinuation
                  ? `${lastThoughtState.agentCount} minds go quiet. ${fmtStat(lastThoughtState.totalPolicies)} ${lastThoughtState.totalPolicies === 1 ? "program" : "programs"} they wrote ${lastThoughtState.totalPolicies === 1 ? "keeps" : "keep"} running.`
                  : `${lastThoughtState.agentCount} minds go quiet. Their ${fmtStat(lastThoughtState.totalPolicies)} ${lastThoughtState.totalPolicies === 1 ? "program remains" : "programs remain"}.`}
              </p>
              <small>Click or press Esc to continue</small>
            </div>
          )}

          {/* Wave 3: Highlight Reel Minimal Folio Caption (§4b) */}
          {reelCaption && !lastThoughtState && (
            <div class="eridu-reel-caption" role="status" aria-live="polite">
              <em>Day {reelCaption.day}</em>
              <b>{reelCaption.title}</b>
              <button
                type="button"
                class="obs-x"
                onClick={stopWelcomeTour}
                aria-label="Skip highlight reel"
                title="Skip highlight reel"
              >
                ×
              </button>
            </div>
          )}

          {/* Sprint 8 Owner Upgrade: Left-Hand Visual Chronicle Feed (starts folded so Explore opens calm) */}
          {!outsideExplore && !lastThoughtState && folioPage === null && !archiveOpen && !scoresOpen && (
            <ChronicleFeed
              defaultMinimized={true}
              events={chronicleEvents}
              currentDay={effectiveAfterlifeDay ?? frame?.day ?? state.day}
              theme={theme}
              autoCamera={autoCamera}
              detailLevel={chronicleDetail}
              onDetailLevelChange={setChronicleDetail}
              focusedEventId={autoCamera ? activeAutoChronicleId : null}
              onVisibleEventsChange={(visible) => {
                visibleChronicleEventsRef.current = visible;
                const top = visible[0] ?? null;
                const prevTopId = lastTopChronicleIdRef.current;
                lastTopChronicleIdRef.current = top?.id ?? null;
                if (autoCameraRef.current && top && top.id !== prevTopId) {
                  autoChronicleIndexRef.current = 0;
                  focusChronicleFeedItem(top, 0);
                }
              }}
              onToggleAutoCamera={handleToggleAutoCamera}
              activeCameraPreset={activeCameraPreset}
              onCycleCameraPreset={() => {
                const cycle: ShowcaseCameraPreset[] = [
                  "overview",
                  "harbor",
                  "street_promenade",
                  "citadel",
                  "industrial",
                  "monuments",
                  "follow_caravan",
                  "countryside",
                ];
                const idx = activeCameraPreset ? cycle.indexOf(activeCameraPreset) : -1;
                const next = cycle[(idx + 1) % cycle.length]!;
                triggerShowcaseCameraPreset(next);
              }}
              onResetOverview={() => triggerShowcaseCameraPreset("overview")}
              yielded={Boolean(
                chronicleLogOpen ||
                (state.view === "agents" && viewport.w >= 900) ||
                westLegendOpenNow ||
                leftDrawer !== "none" ||
                railMenu !== "none" ||
                seatDirectoryOpen,
              )}
              onJumpDay={(day, ev) => {
                const total = frameRef.current?.totalDays ?? 100;
                if (day > total) {
                  setAfterlifeDay(day);
                  patchState({ playing: false });
                } else {
                  setAfterlifeDay(null);
                  patchState({ day: Math.max(1, Math.min(total, day)), playing: false });
                }
                if (autoCameraRef.current) {
                  const idx = visibleChronicleEventsRef.current.findIndex((item) => item.id === ev.id);
                  focusChronicleFeedItem(ev, idx >= 0 ? idx : 0);
                }
              }}
              onLocateSite={(ev) => {
                handleLocateSite({
                  label: ev.siteLabel ?? ev.headline,
                  monumentKey: ev.buildingKind ?? null,
                  role: ev.buildingKind ?? null,
                  seat: ev.seat ?? null,
                  fallbackPos: ev.worldPos ?? null,
                });
              }}
              onOpenPolicies={(ev) => {
                if (ev.seat) {
                  setEast(pickCitizensAgentEastState());
                  inspectPolicy(ev.seat, ev.policyId ?? "");
                } else {
                  openFolioPage("policies");
                }
              }}
              onSelectGovernor={(seat) => {
                setEast(pickCitizensAgentEastState());
                jumpToSeat(seat);
              }}
            />
          )}

          {/* Wave 3: Follow POV Compact Telemetry Card (<= 280x140px, §4c & #125 · hidden when full inspector drawer is open!) */}
          {directorMode === "follow" && followTelemetry && !state.selectedSeat && !outsideExplore && !lastThoughtState && hubSection === null && !archiveOpen && !scoresOpen && (
            <div class="eridu-follow-anchor">
              <FollowTelemetryCard
                data={followTelemetry}
                onSelectPolicy={(seat, policyId) => inspectPolicy(seat, policyId)}
                onClose={() => setModeClean("free")}
              />
            </div>
          )}

          {/* Monumental Cyber-Sumer Bottom Timeline Deck (hidden cleanly during Opening Title & Day-100 Ceremony) */}
          {!outsideExplore && !lastThoughtState && (() => {
            const transportDisabled = Boolean(loadError || !frame);
            const safeTotal = Math.max(1, frame?.totalDays ?? state.day);
            // Use authoritative requested `state.day` (clamped) for the timeline head so scrubbing uncached days NEVER snaps back while loading!
            const curAct1Day = Math.max(1, Math.min(safeTotal, state.day));
            // The intraday clock sweeps once per day across the same beat the playback timer uses.
            const dayBeat = effectiveAfterlifeDay != null ? act2PlaybackStepSpec(state.speed) : act1PlaybackStepSpec(state.speed, safeTotal);
            const canAct2 = !afterlifeInvalid && !activeAfterlifeUnavailable;
            const maxAfter = canAct2 ? (validAfterlifeSeries?.lastDay ?? activeRunEnriched?.afterlifeLastDay ?? safeTotal) : safeTotal;
            const continuation = resolveDeckContinuation({
              hasAfterlifeAct: (activeRunEnriched?.afterlifeLastDay ?? 0) > safeTotal,
              loadStatus: afterlifeLoad.status,
              validSeries: validAfterlifeSeries,
              invalidReasonText: afterlifeInvalid
                ? formatValidationReason((afterlifeSeries as MaybeValidatedSeries | null)?.malformedReason)
                : null,
              unavailable: activeAfterlifeUnavailable,
            });
            const chip = formatDockMachineChipBadge(
              {
                finalScore: resolveAuthoritativeDay100Score(activeRunEnriched?.finalScore, frame?.day, frame?.totalDays, frame?.score, timeline),
                afterlifeLastDay: activeRunEnriched?.afterlifeLastDay,
                afterlifeTargetDay: activeRunEnriched?.afterlifeTargetDay,
                afterlifeLastScore: activeRunEnriched?.afterlifeLastScore,
                afterlifeRegime: activeRunEnriched?.afterlifeRegime,
                afterlifeStallVerified: activeRunEnriched?.afterlifeStallVerified,
                isCommunityCity: activeRunEnriched?.isCommunityCity,
              },
              afterlifeSeries,
            );
            const activeLensId = state.view !== "city" ? state.view : legendFilter.lastNonCityView;
            const activeLensLabel = INFO_VIEWS.find((v) => v.id === activeLensId)?.label ?? "Filter";
            const showSouthLegend =
              legendFilter.legendOpen &&
              !(state.view === "agents" && viewport.w >= 900) &&
              hubSection === null &&
              railMenu === "none" &&
              !seatDirectoryOpen &&
              !(viewport.w < 900 && (eastSheetOpenNow || dockOpen));
            const foldLegendCompact = viewport.w >= 900 && viewport.w < 1100 && eastSheetOpenNow;
            const showLegendFilterSwitch =
              activeLensId !== "agents" && activeLensId !== "policies" && activeLensId !== "signals";
            const filterActiveNow = state.view !== "city";
            const filterSummary =
              activeLensId === "custom" ? describeCustomFilterSummary(customFilter) : activeLensLabel;
            return (
              <>
              {frame && state.view === "trade" && !showSouthLegend && !archiveOpen && !scoresOpen && (
                <button
                  type="button"
                  class="trade-building-key"
                  data-testid="trade-building-key"
                  onClick={() => setLegendFilter((prev) => ({ ...prev, legendOpen: true }))}
                  title="District roof tint key (click to open full Trade legend)"
                >
                  <span class="trade-key-label">Buildings:</span>
                  <span class="trade-key-item"><i style="background:#2d8a7e" />Exporter</span>
                  <span class="trade-key-item"><i style="background:#c85a32" />Importer</span>
                  <span class="trade-key-item"><i style="background:#6b7db3" />Balanced</span>
                  <span class="trade-key-item"><i style="background:#d8cfc4" />Quiet</span>
                </button>
              )}
              {frame && effectiveAfterlifeDay != null && !archiveOpen && !scoresOpen && (
                <div class="explore-act2-honesty" data-testid="explore-act2-honesty" role="note">
                  City shown as it stood on Day 100. After that, only the score was recorded.
                </div>
              )}
              {frame && frame.sourceId !== IMPERIAL_MONUMENTS_SHOWCASE_ID && (
                <CuriosityCards
                  visible={
                    !archiveOpen &&
                    !scoresOpen &&
                    hubSection === null &&
                    !seatDirectoryOpen &&
                    !productionOpen &&
                    !showSouthLegend &&
                    !episode.inside &&
                    !storyActive &&
                    !isLiveGameActive &&
                    railMenu === "none"
                  }
                  runtime={{
                    runName: frame.runName,
                    day: effectiveAfterlifeDay ?? frame.day,
                    era: effectiveAfterlifeDay != null ? "act2" : "act1",
                    selectedSeat: state.selectedSeat,
                    lens: state.view,
                  }}
                  onShowQuest={openCuriosityQuest}
                />
              )}
              <SouthDockLayout legendOpen={showSouthLegend} theme={theme}>
                <SouthLegendDrawer
                  open={showSouthLegend}
                  title={state.splitCompare ? `Right: ${activeLensLabel}` : activeLensLabel}
                  filterEnabled={filterActiveNow}
                  showFilterSwitch={showLegendFilterSwitch}
                  foldedCompact={foldLegendCompact}
                  onToggleFilter={toggleFilterEnabled}
                  onClose={closeLegendKeepingFilter}
                  theme={theme}
                  readout={showSouthLegend && frame && activeLensId !== "custom" ? (
                    <ObservabilityLensPanel
                      frame={frame}
                      lens={activeLensId}
                      curtainActive={state.splitCompare && state.view === activeLensId}
                      act2={effectiveAfterlifeDay != null}
                      onToggleCurtain={isLiveGameActive ? undefined : toggleObservabilityCurtain}
                    />
                  ) : null}
                >
                  <InfoViewLegendCard
                    embedded
                    layers={{
                      state,
                      patch: patchState,
                      hover: hoverScore,
                      frame,
                      scoreMultiplier: effectiveAfterlifeDay != null && machineDisplay.multVsD100 != null ? machineDisplay.multVsD100 : 1,
                      scoreScale,
                      isAct2: effectiveAfterlifeDay != null,
                    }}
                    view={activeLensId}
                    policyMetric={state.policyMetric}
                    cartFilter={activeCartFilter}
                    signalFilter={state.signalFilter ?? "all"}
                    tradeProducerGood={state.tradeProducerGood ?? "none"}
                    pathMode={state.tradePathMode ?? "corridors"}
                    good={state.tradeGood ?? ""}
                    onPaths={(tradePathMode, tradeGood) => patchState({ tradePathMode, tradeGood, selectedCartId: null })}
                    showTrafficInAnalysis={state.showTrafficInAnalysis ?? false}
                    frame={frame}
                    telemetry={telemetry}
                    lensStats={lensStats}
                    theme={theme}
                    selectedAgentName={
                      selectedAgent
                        ? (frameIdentityMap.get(selectedAgent.seat)?.nickname ?? selectedAgent.displayName)
                        : null
                    }
                    splitCompare={state.splitCompare}
                    splitRatio={splitRatio}
                    railLeftOffset={railLeftOffset}
                    rightInspectorKind={rightInspectorKind}
                    onMetric={(m) => patchState({ policyMetric: m })}
                    onCartFilter={(f) => patchState({ cartFilter: f })}
                    onSignalFilter={(f) => patchState({ signalFilter: f })}
                    onTradeProducer={(g) => patchState({ tradeProducerGood: g })}
                    onToggleTraffic={(show) => patchState({ showTrafficInAnalysis: show })}
                    onClose={closeLegendKeepingFilter}
                    customFilter={customFilter}
                    onCustomFilterChange={applyCustomFilterConfig}
                    onStageFlowsChange={(stageFlows) => patchState({ stageFlows })}
                    onToggleSignalChannel={(ch) => {
                      const prev = state.signalChannels ?? {};
                      patchState({ signalChannels: { ...prev, [ch]: prev[ch] === false } });
                    }}
                    onJumpDay={(d) => {
                      setAfterlifeDay(null);
                      patchState({ day: d, playing: false });
                    }}
                    onSelectSignalChannelPill={(channel) => {
                      if (channel === "all") {
                        patchState({
                          signalFilter: "all",
                          signalChannels: { direct: true, order: true, market: true, trader: true, self: true },
                        });
                      } else {
                        patchState({
                          signalFilter: channel === "direct" ? "direct" : channel === "market" ? "market" : "all",
                          signalChannels: {
                            direct: channel === "direct",
                            order: channel === "order",
                            market: channel === "market",
                            trader: channel === "trader",
                            self: false,
                          },
                        });
                      }
                    }}
                  />
                </SouthLegendDrawer>
                <BottomTimelineDeck
                  embeddedInSouthDock
                  activeFilterChip={
                    !(state.view === "agents" && viewport.w >= 900) &&
                    (filterActiveNow || (!showSouthLegend && legendFilter.activeView !== "city"))
                      ? {
                          label: activeLensLabel,
                          summary: filterSummary,
                          enabled: filterActiveNow,
                          legendOpen: showSouthLegend,
                          onOpenLegend: () => setLegendFilter((prev) => ({ ...prev, legendOpen: true })),
                          onToggleEnabled: toggleFilterEnabled,
                        }
                      : null
                  }
                  dockRef={dockRef}
                theme={theme}
                sourceId={state.sourceId}
                currentDay={curAct1Day}
                totalDays={safeTotal}
                afterlifeDay={effectiveAfterlifeDay}
                timeline={timeline}
                milestones={frame?.milestones ?? []}
                frame={frame}
                currentScore={frame?.score}
                playing={state.playing}
                speed={state.speed}
                speeds={SPEEDS}
                transportDisabled={transportDisabled}
                playDisabled={afterlifeDay != null && (afterlifeInvalid || Boolean(activeAfterlifeUnavailable))}
                canStepBack={!transportDisabled && !(afterlifeDay == null && curAct1Day <= 1)}
                canStepForward={
                  !transportDisabled &&
                  !(afterlifeDay != null
                    ? (afterlifeInvalid || Boolean(activeAfterlifeUnavailable) || afterlifeDay >= (validAfterlifeSeries?.lastDay ?? activeRunEnriched?.afterlifeLastDay ?? afterlifeDay))
                    : curAct1Day >= Math.max(1, (canAct2 ? (validAfterlifeSeries?.lastDay ?? activeRunEnriched?.afterlifeLastDay) : null) ?? safeTotal))
                }
                loadFailed={Boolean(loadError && !frame)}
                currentDayFrac={dayFrac}
                dayBeatMs={dayBeat.ms}
                dayBeatDays={dayBeat.step}
                onScrubTime={(t, phase) => {
                  const day = Math.floor(t);
                  const frac = Math.max(0, Math.min(1, t - day));
                  // Walkers, carts and boats follow the time of day; buildings and scores wait for the whole day.
                  sceneRef.current?.setDayProgress?.(frac, { scrub: true });
                  if (phase === "up" || phase === "key") setIntraday({ sourceId: state.sourceId, day, frac });
                }}
                onDayProgress={(t, settled) => {
                  const day = Math.floor(t);
                  const frac = Math.max(0, Math.min(1, t - day));
                  sceneRef.current?.setDayProgress?.(frac);
                  if (settled && day === stateRef.current.day) setIntraday({ sourceId: stateRef.current.sourceId, day, frac });
                }}
                onTogglePlay={() => {
                  if (transportDisabled || (afterlifeDay != null && (afterlifeInvalid || Boolean(activeAfterlifeUnavailable)))) return;
                  togglePlayback();
                }}
                onSetSpeed={(spd) => patchState({ speed: spd })}
                onStepBack={() => {
                  if (transportDisabled) return;
                  if (afterlifeDay != null) {
                    if (afterlifeDay <= safeTotal + 1) setAfterlifeDay(null);
                    else setAfterlifeDay(afterlifeDay - 1);
                  } else {
                    const nextDay = Math.max(1, curAct1Day - 1);
                    if (activeLiveStatus.isLiveRun && nextDay < activeLiveStatus.committedDays) {
                      setFollowingLive(false);
                    }
                    patchState({ day: nextDay, playing: false });
                  }
                }}
                onStepForward={() => {
                  if (transportDisabled) return;
                  if (afterlifeDay != null) {
                    if (canAct2 && afterlifeDay < maxAfter) setAfterlifeDay(afterlifeDay + 1);
                  } else if (curAct1Day >= safeTotal && canAct2 && maxAfter > safeTotal) {
                    scrubAfterlifeDay(safeTotal + 1);
                  } else {
                    const maxAct1 = activeLiveStatus.isLiveRun ? activeLiveStatus.committedDays : safeTotal;
                    patchState({ day: Math.min(maxAct1, curAct1Day + 1), playing: false });
                  }
                }}
                tourCount={tourStops.length}
                tourIndex={tourIdx}
                onStepTour={stepTour}
                onSelectCameraPreset={triggerShowcaseCameraPreset}
                activeCameraPreset={activeCameraPreset}
                autoCamera={autoCamera}
                onToggleAutoCamera={handleToggleAutoCamera}
                cinematicTourActive={Boolean(reelCaption)}
                onToggleCinematicTour={() => {
                  if (reelCaption) stopWelcomeTour();
                  else startWelcomeTour();
                }}
                followAgentActive={directorMode === "follow"}
                followedAgentLabel={
                  followedSeat
                    ? (frameIdentityMap.get(followedSeat)?.nickname ?? followedSeat)
                    : null
                }
                onToggleFollowAgent={toggleFollowAgent}
                freeOrbitActive={directorMode === "free"}
                onResetFreeOrbit={() => setModeClean("free")}
                audioEnabled={audioEnabled}
                onToggleAudio={handleToggleAudio}
                onJumpToMilestone={(m) => {
                  const total = frame?.totalDays ?? 100;
                  if (m.day > total) setAfterlifeDay(m.day);
                  else {
                    setAfterlifeDay(null);
                    patchState({ day: Math.max(1, Math.min(total, m.day)), playing: false });
                  }
                  if (m.kind === "castle" || m.kind === "monument") {
                    sceneRef.current?.focusChronicleEvent?.({
                      label: m.title ?? (m.kind === "castle" ? "Citadel" : "Monuments"),
                      category: "citadel",
                      force: true,
                    });
                  } else {
                    sceneRef.current?.setCameraPreset("overview");
                  }
                }}
                studyOpen={studyOpen}
                onStudy={frame && !frame.isSynthetic && effectiveAfterlifeDay==null ? () => {
                  const nextStudy = !studyOpen;
                  setProductionOpen(false);
                  setStudyOpen(nextStudy);
                  setCameraMenu(false);
                  if (nextStudy) {
                    const sc = sceneRef.current as (MountedObservatoryScene & {
                      setCurtainSplit?: (enabled: boolean, xRatio01: number, rightViewSpec?: InfoView) => void;
                    }) | null;
                    sc?.setCurtainSplit?.(false, 0.5);
                    setEast(stateRef.current.view === "agents" ? { mode: "all", collapsed: true } : { mode: null, collapsed: false });
                    if (viewport.w < 900) {
                      setDockOpen(false);
                      setRailMenu("none");
                      setSeatDirectoryOpen(false);
                    }
                    patchState({selectedCartId:null,selectedSeat:null,selectedBuilding:null,selectedPolicyId:null,playing:false,splitCompare:false});
                  }
                } : undefined}
                onStartStoryWalkthrough={startStoryWalkthrough}
                storyWalkthroughActive={storyActive}
                rivalOptions={rivalOptions}
                selectedRivalId={selectedRivalId}
                onSelectRivalId={setSelectedRivalId}
                onSelectRivalAtDay={handleSelectRivalAtDay}
                rivalLoading={rivalLoading}
                isLiveRun={activeLiveStatus.isLiveRun}
                committedDays={activeLiveStatus.committedDays}
                targetDays={activeLiveStatus.targetDays}
                followingLive={followingLive}
                onToggleFollowLive={handleToggleFollowLive}
                onFollowLiveChange={setFollowingLive}
                canTriggerAfterlife={Boolean(
                  runnerCaps.localRunner &&
                  runnerCaps.pythonAvailable &&
                  activeRunEnriched &&
                  activeRunEnriched.kind === "real" &&
                  !activeRunEnriched.isCommunityCity &&
                  !activeLiveStatus.isLiveRun &&
                  /^runs\/[^/]+\/export\/?$/i.test(state.sourceId) &&
                  !activeRunEnriched.afterlifeLastDay &&
                  !validAfterlifeSeries,
                )}
                afterlifeTriggerRunning={Boolean(
                  activeRunEnriched &&
                  runnerJobs.some(
                    (j) =>
                      j.mode === "afterlife" &&
                      j.runId.toLowerCase() === activeRunEnriched.name.toLowerCase() &&
                      (j.status === "starting" || j.status === "running" || j.status === "exporting"),
                  ),
                )}
                onTriggerAfterlife={handleTriggerAfterlife}
                showReplay={showEndOfRun}
                onReplay={replayFromStart}
                continuation={continuation}
                afterlifeLastDay={activeRunEnriched?.afterlifeLastDay}
                protocolTargetDay={protocolTargetDay}
                machineDisplay={machineDisplay}
                machineChip={{ text: chip.text, cls: chip.cls }}
                llmCallsText={hasValidAfterlifeTelemetry(machineDisplay, validAfterlifeSeries) ? "0" : "…"}
                onScrubDay={(d) => {
                  setClampedNotice(null);
                  setAfterlifeDay(null);
                  lastAct1AdvanceTsRef.current = performance.now();
                  if (activeLiveStatus.isLiveRun) {
                    setFollowingLive(d >= activeLiveStatus.committedDays);
                  }
                  // Preserve user `playing` state cleanly when scrubbing (dragging already suspends timer via `onScrubbingChange`)!
                  patchState({ day: d });
                }}
                onScrubAfterlifeDay={scrubAfterlifeDay}
                onExitAgentsRemoved={() => {
                  setClampedNotice(null);
                  setAfterlifeDay(null);
                  patchState({ day: safeTotal, playing: false });
                }}
                onScrubbingChange={handleScrubbingChange}
                onRetryAfterlife={retryAfterlife}
                onOpenEconomy={() => openEconomyModal(effectiveAfterlifeDay != null ? "trends" : "overview")}
                productionOpen={productionOpen}
                onProductionOpenChange={setProductionOpen}
                showcaseBadgeLabel={
                  state.sourceId === IMPERIAL_MONUMENTS_SHOWCASE_ID
                    ? "Imperial Showcase · Built showcase, not a recorded run"
                    : state.sourceId === CLASSIC_MAXED_CITY_ID || state.sourceId.startsWith("synthetic:max-")
                    ? (state.levelPreviewOverride != null
                        ? `L${state.levelPreviewOverride} Architectural Preview`
                        : curAct1Day >= 96
                          ? "L10 Metropolis Showcase"
                          : `Day ${curAct1Day} · L${Math.min(10, 1 + Math.floor(((Math.max(1, curAct1Day) - 1) / 94) * 9))} Showcase`)
                    : null
                }
                resetKey={`${state.view}|${scoresOpen ? 1 : 0}|${archiveOpen ? 1 : 0}|${state.cinema ? 1 : 0}`}
              />
              </SouthDockLayout>
              </>
            );
          })()}

          {/* ERiDU v11 Listing-Search Funnel Run Selector Modal (hotkey R) */}
          {archiveOpen && (
            <Suspense fallback={null}><RunSelectorFunnel
              runs={runs}
              initialQuery={{ search: atlasSearch }}
              activeSourceId={state.sourceId}
              enrichRun={enrichRunOption}
              resolveDisplay={(r) => resolveArchiveRunDisplay(r, effectiveLoadedSeriesMap.get(r.name), effectiveFailedAfterlifeMap.get(r.name))}
              buildRunLink={(name) => buildDeepLinkUrl(`${location.origin}${location.pathname}`, { run: name })}
              catalogError={catalogError}
              onRetryCatalog={() => setCatalogRetryNonce((n) => n + 1)}
              onSelectRun={run => {
                if (run.id === IMPERIAL_MONUMENTS_SHOWCASE_ID) { enterWorldMode(); enterShowcase(); }
                else { enterWorldMode(run.name); navigate("explore"); selectRunOption(run); }
              }}
              onCompareRuns={(a,b)=>{enterWorldMode(a.name);navigate("explore");handleCompareRuns(a,b);}}
              onLaunchStory={q=>{enterWorldMode(q.run.name);navigate("explore");handleLaunchStory(q);}}
              onSelectClassicMetropolis={()=>{ enterWorldMode(); navigate("explore"); launchClassicMaxedCity(); }}
              onOpenNewRun={openNewRunStudio}
              activeLiveCount={activeLiveCount}

              onPreviewRun={setPreviewRunId}
              onClose={() => setArchiveOpen(false)}
              theme={theme}
            /></Suspense>
          )}

          {/* Cycle 5/6: Non-Blocking New Run Studio Slide-Over Drawer (hotkey Shift+N, lazy-loaded!) */}
          {runStudioOpen && (
            <NewRunStudio
              open={runStudioOpen}
              theme={theme}
              capabilities={runnerCaps}
              existingRunNames={existingRunNames}
              initialConfig={studioInitialConfig}
              activeCityTemplate={activeCityTemplate}
              onClose={() => setRunStudioOpen(false)}
              onJobStarted={handleJobStarted}
              onWatchRun={handleWatchLiveRun}
              onRefreshCatalog={handleRefreshCatalog}
            />
          )}

          {/* Controlled Archival Live Simulations Sheet (ZERO floating bottom-right pill at rest · lazy-loaded when opened!) */}
          {liveDockOpen && !runStudioOpen && hubSection === null && !scoresOpen && !archiveOpen && (
            <LiveActivityDock
              open={liveDockOpen}
              onClose={() => setLiveDockOpen(false)}
              jobs={runnerJobs}
              liveRuns={liveCatalogRuns}
              activeRunName={activeRunEnriched?.name ?? frame?.runName ?? null}
              theme={theme}
              localRunnerAvailable={runnerCaps.localRunner}
              suppressCollapsedPill={true}
              onExpandedChange={setDockExpanded}
              onWatchRun={handleWatchLiveRun}
              onOpenFinalRun={handleOpenFinalRun}
              onStopJob={handleStopJob}
              onRefreshCatalog={handleRefreshCatalog}
              onOpenNewRun={() => { setLiveDockOpen(false); openNewRunStudio(); }}
            />
          )}

          {/* Unified Visual Economy & Trajectory (1->400) Observatory (hotkey E) */}
          {scoresOpen && frame && (
            <ScoresModal
              sourceId={state.sourceId}
              frame={frame}
              timeline={timeline}
              afterlifeDay={effectiveAfterlifeDay}
              afterlifeLoad={afterlifeLoad}
              catalogAdvertisedAfterlife={activeCatalogAdvertisedAfterlife}
              catalogFinalScore={activeRunEnriched?.afterlifeLastScore ?? null}
              onRetryAfterlife={retryAfterlife}
              initialTab={scoresTab}
              onSelectDay={(d) => { setClampedNotice(null); setAfterlifeDay(null); patchState({ day: d, playing: false }); }}
              onSelectAfterlifeDay={(d) => scrubAfterlifeDay(d)}
              onJumpSeat={(seat) => jumpToSeat(seat)}
              onChangeFolioPage={openFolioPage}
              act2={effectiveAfterlifeDay != null}
              onClose={() => openFolioPage(null)}
            />
          )}

          {/* Achievements Folio Page (Sprint 8 Track C · Wonders, Harbor, Civic works) */}
          {achievementsOpen && frame && (
            <AchievementsPage
              frame={frame}
              timeline={timeline}
              placedWonders={sceneRef.current?.getPlacedWonders?.() ?? []}
              onChangeFolioPage={openFolioPage}
              onClose={() => openFolioPage(null)}
              onLocateWorldPos={(pos, radius = 24) => {
                stopWelcomeTour();
                setModeClean("free");
                setSkylineActive(false);
                setActiveCameraPreset(null);
                openFolioPage(null);
                const fb = (sceneRef.current as { focusBuilding?: (p: [number, number, number], r?: number) => void } | null)?.focusBuilding;
                fb?.([pos[0], pos[1], pos[2]], radius);
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}

