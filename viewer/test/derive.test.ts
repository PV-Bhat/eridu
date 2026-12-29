import { describe, expect, it } from "vitest";
import { SPEEDS, validSortedRuns, type RunEntry } from "../src/app";
import { ClockBus, shouldFlushClock } from "../src/city";
import { archetypeOf, classifyActionChange } from "../src/city/character-card";
import { computeEfficiency, dailyEfficiencySeries } from "../src/compute";
import { deliveryCounts, highlight, messageMatrix, seatDay } from "../src/derive";
import { clearRunCache, naturalCompare, naturalSort, openCachedRun, registerRun, Run } from "../src/load";
import { clampTooltipPos, HOVER_HYSTERESIS_MS } from "../src/network/live";
import { programComplexityKpis } from "../src/programs";
import {
  act2SliderKeyTarget,
  aggregateCityEconomy,
  applyAfterlifeLoadToPersistedMaps,
  buildBibtexCitation,
  buildDeepLinkUrl,
  buildFindingsCsvRow,
  buildFindingsJsonRecord,
  buildFullProvenanceText,
  buildSocialFeed,
  buildingMixFromRoles,
  clampSplitRatio,
  cleanEllipsis,
  cleanPolicyActions,
  commodityColor,
  commodityMixOf,
  computeArchiveCounts,
  computeCausalAct2VisualState,
  computeFig3RegimeData,
  computeGiniAndTopShare,
  computeMedian,
  computePublicationExclusionReason,
  computeRegimeSensitivity,
  countRuns,
  dayFromScrubRatio,
  deriveArchetypeFromRoles,
  deriveHomeBuildingFromRoles,
  effectiveRunAfterlifeRegime,
  enrichRunOption,
  escapeCsvCell,
  exportAfterlifeRegimeValue,
  FINDINGS_CSV_HEADER,
  filterAgents,
  filterAndSortRuns,
  filterPoliciesByTab,
  act1PlaybackStepSpec,
  act2PlaybackStepSpec,
  filterSpeechBubbles,
  findMessageIdForBubble,
  formatBoardPostDateLabel,
  formatCompact,
  formatDeliveryLabel,
  formatDistrictCompass,
  formatDockMachineChipBadge,
  formatFig2SeriesStatus,
  formatProtocolContinuationSuffix,
  formatRegimeBadge,
  formatValidationReason,
  globalLogBarPct,
  hasValidAfterlifeTelemetry,
  humanizeIdentifier,
  humanizePolicyName,
  initialObservatoryStateFromSearch,
  initialPanelAndEraFromSearch,
  isCatalogAdvertisedContinuation,
  isLabelInHudSafeZone,
  isValidAfterlifeSeries,
  isVerifiedStallRun,
  maxHeightForCityScore,
  niceDayTicks,
  plainEnglishPolicySummary,
  pluralize,
  policiesRelatedToRole,
  policyCircuitBadges,
  policyMetricStats,
  rankAgentsByMetric,
  resolveArchiveRunDisplay,
  resolveAuthoritativeDay100Score,
  resolveMachineDayDisplay,
  resolvePublishedContinuationSummary,
  resolveSelectedCartState,
  rollupPieSlices,
  rulerPortraitForAgent,
  runsCatalogSignature,
  selectFig2RepresentativeRuns,
  signalLayerCounts,
  splitViewTags,
  trajectoryDayFromRatio,
  trendLogTransform,
  wealthCompositionOf,
  zoomTierLabel,
  type UnavailableContinuationInfo,
} from "../src/prototype";
import { COMMODITY_HEX, type ResearchDayFrame, type RunOption } from "../src/prototype/types";
import {
  applyExpectedD100Baseline,
  canonicalCorpusFullSeriesString,
  classifyAfterlifeSeries,
  fmtStat,
  formatRunDisplay,
  resolveModelBrand,
  type CorpusRunRecord,
} from "../src/prototype/brand";
import {
  buildFrameFromRealDay,
  clearAfterlifeCache,
  clearResearchDayCache,
  hydrateCommunityCities,
  hydrateCorpusRuns,
  isCorpusOnlyRun,
  listAvailableRuns,
  loadResearchDay,
  loadRunAfterlifeResult,
  parseDayEventsJsonlFast,
  resetRunListCache,
  resolveAutoRunId,
  resolveAuthoritativeBlueprints,
  resolveInitialSource,
  resolvePublicUrl,
  scopeBlueprintsToDay,
} from "../src/prototype/run-adapter";
import type { Snapshot } from "../src/types";
import { applyRelativeCamera, CameraLockController, compareMetrics, projectCamera } from "../src/split";
import { loadAll } from "../src/story";
import { economyKpis, formatReplyText, sortSeatRows } from "../src/views";

const files = import.meta.glob("../fixtures/bot-run/observer/**/*", { query: "?raw", import: "default", eager: true }) as
  Record<string, string>;
const run = () => new Run(async (p) => files[`../fixtures/bot-run/${p}`] ?? null).open();

describe("derivations over the bot-run fixture", () => {
  it("counts direct messages by sender and recipient", async () => {
    const r = await run();
    const snap = await r.snapshot(r.manifest.committed_days);
    const m = messageMatrix(snap, r.manifest.seats);
    const total = m.flat().reduce((a, b) => a + b, 0);
    const direct = Object.values(snap.messages).filter((x) => !x.broadcast).length;
    expect(total).toBe(direct);
    expect(m.every((row, i) => row[i] === 0 || r.manifest.seats.length === 1)).toBe(true);
  });

  it("counts delivery states exactly as recorded", async () => {
    const r = await run();
    const snap = await r.snapshot(r.manifest.committed_days);
    const c = deliveryCounts(snap);
    const recorded = Object.values(snap.messages).reduce((n, m) => n + Object.keys(m.delivery).length, 0);
    const counted = [c.direct, c.broadcast].reduce((n, x) => n + x.shown + x.queued + x.expired + x.notShown + x.gameEnded, 0);
    expect(counted).toBe(recorded);
    expect(c.direct.gameEnded + c.broadcast.gameEnded).toBeGreaterThan(0);
  });

  it("collects one seat's day, including a retried attempt", async () => {
    const r = await run();
    const day = seatDay(await r.dayEvents(2), "S00");
    expect(day.attempts.map((a) => [a.number, a.transport, a.accepted])).toEqual([[1, "failed", false], [2, "ok", true]]);
    expect(day.resolved).toBe("accepted (parsed)");
    expect(day.wake!.bytes).toBeGreaterThan(0);
  });

  it("highlights byte spans, not character spans", () => {
    const prompt = "é from A: héllo\n";
    const bytes = new TextEncoder().encode(prompt);
    const start = bytes.length - new TextEncoder().encode("héllo\n").length;
    const parts = highlight(prompt, [{ item: "message:m1", start, end: start + 6 }]);
    expect(parts.map((p) => p.text).join("")).toBe(prompt);
    expect(parts.find((p) => p.item)!.text).toBe("héllo");
  });
});

describe("natural numeric sorting, caching, economy KPIs, and split comparison", () => {
  it("sorts Agent-1..20, S00..S19, and o1..o100 naturally", () => {
    expect(naturalSort(["Agent-10", "Agent-2", "Agent-1", "Agent-20", "Agent-3"]))
      .toEqual(["Agent-1", "Agent-2", "Agent-3", "Agent-10", "Agent-20"]);
    expect(naturalSort(["o100", "o2", "o10", "o1", "o9"]))
      .toEqual(["o1", "o2", "o9", "o10", "o100"]);
    expect(naturalCompare("S02", "S10")).toBeLessThan(0);
  });

  it("filters blank/invalid run entries and sorts live runs first then naturally", () => {
    const raw: RunEntry[] = [
      { base: "", name: "Blank base", live: false, status: "complete", committed_days: 5, days: 5 },
      { base: "runs/empty", name: "   ", live: false, status: "complete", committed_days: 5, days: 5 },
      { base: "runs/r10", name: "run-10", live: false, status: "complete", committed_days: 10, days: 10 },
      { base: "runs/r2", name: "run-2", live: false, status: "complete", committed_days: 10, days: 10 },
      { base: "runs/live1", name: "run-99", live: true, status: "in progress", committed_days: 3, days: 10 },
    ];
    expect(validSortedRuns(raw).map((r) => r.name)).toEqual(["run-99", "run-2", "run-10"]);
    expect(SPEEDS).toEqual([0.5, 1, 2, 4, 10, 25]);
  });

  it("caches opened runs and resolved snapshots to avoid duplicate fetches", async () => {
    clearRunCache();
    let fetches = 0;
    const makeFetch = () => async (p: string) => { fetches++; return files[`../fixtures/bot-run/${p}`] ?? null; };
    const a = await openCachedRun("bot-test", makeFetch);
    const before = fetches;
    const b = await openCachedRun("bot-test", makeFetch);
    expect(b).toBe(a);
    expect(fetches).toBe(before);

    const snap = await a.snapshot(1);
    expect(a.peekSnapshot(1)).toBe(snap);

    registerRun("alias-test", a);
    expect(await openCachedRun("alias-test")).toBe(a);
    clearRunCache();
  });

  it("computes Economy KPIs, Compute efficiency, and Split comparison metrics cleanly", async () => {
    const r = await run();
    const d = await loadAll(r);
    const last = r.manifest.committed_days;
    const snap = await r.snapshot(last);

    const kpis = economyKpis(r, snap, d, last);
    expect(kpis.score).toBe(snap.score);
    expect(kpis.perAgent).toBeCloseTo(snap.score / r.manifest.n, 4);
    expect(kpis.monumentsBuilt).toBe(0);

    const eff = computeEfficiency(r, d);
    expect(eff.totalWakes).toBeGreaterThan(0);

    // Compare run against a modified clone with different N and seed (must never refuse!)
    const other = await run();
    other.manifest = { ...other.manifest, n: other.manifest.n + 5, seed: `${other.manifest.seed}-alt` };
    const cmp = compareMetrics(r, d, other, d, last);
    expect(cmp.differentN).toBe(true);
    expect(cmp.differentSeed).toBe(true);
    expect(cmp.wealthA).toBe(cmp.wealthB);
    expect(cmp.perAgentA).toBeGreaterThan(cmp.perAgentB);
  });

  it("derives deterministic RPG archetypes, action change badges, and relative camera deltas", () => {
    expect(archetypeOf([])).toBe("Unsettled Pioneer");
    expect(archetypeOf([{ type: "winery", level: 3 }, { type: "house", level: 2 }])).toBe("Master Vintner");
    expect(archetypeOf([{ type: "guild hall", level: 2 }, { type: "guild hall", level: 1 }])).toBe("Guild Architect");
    expect(archetypeOf([{ type: "kiln", level: 3 }, { type: "clay pit", level: 2 }])).toBe("Master Mason");

    expect(classifyActionChange("built winery (B4)", false)).toBe("built");
    expect(classifyActionChange("upgraded house to level 3", false)).toBe("upgraded");
    expect(classifyActionChange("demolished farm", false)).toBe("removed");
    expect(classifyActionChange("gave 5 wine to Agent-2", false)).toBe("transfer");
    expect(classifyActionChange("added policy feed_all", false)).toBe("policy-new");
    expect(classifyActionChange("edited policy feed_all", false)).toBe("policy-edit");
    expect(classifyActionChange("deleted policy old", false)).toBe("policy-del");
    expect(classifyActionChange("build winery", true)).toBe("refused");

    // Relative camera sync preserves each city's distinct zoom & center while applying pan delta & zoom ratio
    const camB = applyRelativeCamera({ x: 10, z: -5, zoom: 12 }, { dx: 3.5, dz: -2, zoomRatio: 1.5 });
    expect(camB).toEqual({ x: 13.5, z: -7, zoom: 18 });
  });

  it("synchronizes Split View cameras bidirectionally around the castle with zero feedback loop and zero drift", () => {
    const makePane = (defaultZoom: number, onEcho?: (st: { x: number; z: number; zoom: number; defaultZoom?: number }) => void) => {
      let state = { x: 4, z: -3, zoom: defaultZoom * 0.8, defaultZoom };
      let setCalls = 0;
      return {
        getState: () => ({ ...state }),
        setState: (next: { x: number; z: number; zoom: number; defaultZoom?: number }) => {
          setCalls++;
          state = { ...next, defaultZoom: next.defaultZoom ?? defaultZoom };
          onEcho?.(state); // deliberately try to trigger a re-entrant callback to verify zero feedback loop!
        },
        reset: () => { state = { x: 2, z: -1, zoom: defaultZoom, defaultZoom }; },
        get calls() { return setCalls; },
      };
    };

    const ctrl = new CameraLockController();
    const paneA = makePane(20, (st) => ctrl.onUserMove("a", st)); // N=5 defaultZoom=20
    const paneB = makePane(10, (st) => ctrl.onUserMove("b", st)); // N=10 defaultZoom=10
    ctrl.attach("a", paneA);
    ctrl.attach("b", paneB);
    ctrl.configure(true, false);

    // Initial ready aligns both panes dead-center around the castle (0, 0) at their natural default zooms
    ctrl.onPaneReady("b");
    expect(paneA.getState()).toMatchObject({ x: 0, z: 0, zoom: 20 });
    expect(paneB.getState()).toMatchObject({ x: 0, z: 0, zoom: 10 });

    // Drag & zoom Pane A -> Pane B tracks by exact castle-relative bijection with zero re-entrant loop
    const beforeA = paneA.calls, beforeB = paneB.calls;
    ctrl.onUserMove("a", { x: 6, z: -4, zoom: 30, defaultZoom: 20 }); // 1.5x zoom
    expect(paneB.calls).toBe(beforeB + 1);
    expect(paneA.calls).toBe(beforeA); // zero feedback echo back to A!
    expect(paneB.getState().zoom).toBeCloseTo(15, 5); // 1.5x of 10
    expect(paneB.getState().x).toBeCloseTo(12, 5);
    expect(paneB.getState().z).toBeCloseTo(-8, 5);

    // Reverse drag/zoom from Pane B -> Pane A returns to exact original coordinates (zero drift!)
    const back = projectCamera(paneB.getState(), 10, 20, false);
    expect(back.x).toBeCloseTo(6, 5);
    expect(back.z).toBeCloseTo(-4, 5);
    expect(back.zoom).toBeCloseTo(30, 5);

    ctrl.onUserMove("b", { x: -4, z: 2, zoom: 20, defaultZoom: 10 });
    expect(paneA.getState()).toMatchObject({ x: -2, z: 1, zoom: 40 });

    // Toggle lock OFF -> panes move independently; toggle lock ON -> immediately realigns around castle
    ctrl.configure(false, false);
    const snapB = paneB.getState();
    ctrl.onUserMove("a", { x: 99, z: 99, zoom: 50, defaultZoom: 20 });
    expect(paneB.getState()).toEqual(snapB);

    ctrl.configure(true, true); // same N = exact 1:1 lock around castle
    expect(paneA.getState()).toMatchObject({ x: 0, z: 0, zoom: 10 });
    expect(paneB.getState()).toMatchObject({ x: 0, z: 0, zoom: 10 });
    ctrl.onUserMove("a", { x: 7, z: -5, zoom: 18, defaultZoom: 20 });
    expect(paneB.getState()).toMatchObject({ x: 7, z: -5, zoom: 18 });
  });

  it("computes daily efficiency series, program complexity KPIs, Economy sorting, and formatted replies", async () => {
    const r = await run();
    const d = await loadAll(r);
    const last = r.manifest.committed_days;
    const snap = await r.snapshot(last);

    const series = dailyEfficiencySeries(r, d);
    expect(series.days.length).toBe(last);
    expect(series.scoreGained.length).toBe(last);
    expect(series.wakes.length).toBe(last);

    const pk = programComplexityKpis(d, last, r.manifest.seats);
    expect(pk.signals).toBeGreaterThanOrEqual(0);
    expect(pk.policies).toBeGreaterThanOrEqual(0);

    const byWealth = sortSeatRows(Object.entries(snap.seats), "wealth", "desc");
    expect(byWealth.length).toBe(Object.keys(snap.seats).length);
    for (let i = 1; i < byWealth.length; i++) {
      const prev = byWealth[i - 1]![1].ledger, cur = byWealth[i]![1].ledger;
      expect(prev.coin - prev.debt + prev.stock + prev.escrow + prev.buildings)
        .toBeGreaterThanOrEqual(cur.coin - cur.debt + cur.stock + cur.escrow + cur.buildings);
    }

    expect(formatReplyText('{"actions":["build"]}').isJson).toBe(true);
    expect(formatReplyText('{"actions":["build"]}').formatted).toContain('\n  "actions"');
    expect(formatReplyText("plain reply").isJson).toBe(false);
  });

  it("throttles playback clock flushes to ~10Hz while flushing immediately on phase/beat boundaries and clamping tooltips", () => {
    const bus = new ClockBus();
    const seen: [number, number, number][] = [];
    const unsub = bus.subscribe((d, c, p) => seen.push([d, c, p]));
    bus.emit(3, 1.25, 5);
    expect(bus.liveDay).toBe(3);
    expect(bus.liveClock).toBe(1.25);
    expect(seen).toEqual([[3, 1.25, 5]]);
    unsub();
    bus.emit(3, 1.5, 5);
    expect(seen.length).toBe(1);

    // Intra-phase tiny 16ms rAF steps do NOT trigger React re-renders
    expect(shouldFlushClock(0.1, 0.104, 5, 16, 100)).toBe(false);
    // Elapsed >= 100ms (~10 Hz) flushes cleanly
    expect(shouldFlushClock(0.1, 0.125, 5, 102, 100)).toBe(true);
    // Crossing a discrete phase beat (floor changes) flushes immediately even at 16ms
    expect(shouldFlushClock(0.99, 1.01, 5, 16, 100)).toBe(true);
    // Crossing appliedAt phase boundary flushes immediately even at 16ms
    expect(shouldFlushClock(0.4, 0.9, 5, 16, 100)).toBe(true);

    // Hover hysteresis is configured in the smooth 80-120ms band
    expect(HOVER_HYSTERESIS_MS).toBeGreaterThanOrEqual(80);
    expect(HOVER_HYSTERESIS_MS).toBeLessThanOrEqual(120);

    // Edge tooltips clamp inside normal and compact Split panes on all 4 edges
    const rect = { left: 100, top: 50, width: 600, height: 400 };
    const normal = clampTooltipPos(200, 150, rect, 260, 90, 12);
    expect(normal.x).toBe(114);
    expect(normal.y).toBe(88);

    const nearRightBottom = clampTooltipPos(690, 440, rect, 260, 90, 12);
    expect(nearRightBottom.x + 260).toBeLessThanOrEqual(rect.width - 12);
    expect(nearRightBottom.y + 90).toBeLessThanOrEqual(rect.height - 12);
    expect(nearRightBottom.x).toBeGreaterThanOrEqual(12);
    expect(nearRightBottom.y).toBeGreaterThanOrEqual(12);

    const tinyPane = clampTooltipPos(105, 55, { left: 100, top: 50, width: 280, height: 120 }, 260, 90, 12);
    expect(tinyPane.x).toBeGreaterThanOrEqual(12);
    expect(tinyPane.y).toBeGreaterThanOrEqual(12);
  });

  it("parses Research Observatory URL params, Policy Density stats, agent search, and split tags", () => {
    expect(formatCompact(72_435)).toBe("72.4k");
    expect(formatCompact(13_780_000)).toBe("13.8M");
    expect(formatCompact(1_250_000_000)).toBe("1.25B");

    const parsed = initialObservatoryStateFromSearch("?prototype=1&source=synthetic:n100&day=18&view=policies&metric=firings&zoom=macro&split=1&labels=0");
    expect(parsed.sourceId).toBe("synthetic:n100");
    expect(parsed.day).toBe(18);
    expect(parsed.view).toBe("policies");
    expect(parsed.policyMetric).toBe("firings");
    expect(parsed.zoom).toBe("macro");
    expect(parsed.splitCompare).toBe(true);
    expect(parsed.showLabels).toBe(false);
    const shared = initialObservatoryStateFromSearch("?lens=trade&paths=streets&cartFilter=policy&good=bread&sky=cyber_dusk");
    expect(shared).toMatchObject({view:"trade",tradeGood:"bread",tradePathMode:"streets",cartFilter:"policy",atmospherePreset:"synthwave_dawn"});

    const mockFrame = {
      sourceId: "synthetic:n100",
      runName: "Synthetic N=100",
      isSynthetic: true,
      day: 18,
      totalDays: 30,
      agentCount: 2,
      score: 50000,
      totalBuildings: 120,
      awakeCount: 1,
      asleepCount: 1,
      totalPolicies: 9,
      totalFiringsToday: 14,
      totalRefusalsToday: 1,
      totalLoopPassesToday: 5,
      castle: { level: 2, monumentsBuilt: [], monumentsInProgress: [], openOrders: 1, openTraders: 1 },
      agents: [
        {
          seat: "S00", displayName: "Agent-1", index: 0, q: 1, r: 0, colorHex: 0xc04b38, coin: 100, wealth: 1200, workers: 8,
          stock: {}, awake: true, effort: "medium", computeSpentToday: 2, computeBalance: 10, roles: {} as never,
          totalBuildings: 40, guildHallCount: 1, maxHouseLevel: 2, signals: [], policies: [],
          policyCount: 3, firingsToday: 4, refusalsToday: 0, loopPassesToday: 1, libraryImports: 1, specialization: "Farming & Bakery",
        },
        {
          seat: "S01", displayName: "Agent-2", index: 1, q: 0, r: 1, colorHex: 0x39629c, coin: 200, wealth: 3400, workers: 12,
          stock: {}, awake: false, effort: "low", computeSpentToday: 0, computeBalance: 15, roles: {} as never,
          totalBuildings: 80, guildHallCount: 3, maxHouseLevel: 3, signals: [], policies: [],
          policyCount: 6, firingsToday: 10, refusalsToday: 1, loopPassesToday: 4, libraryImports: 2, specialization: "Kiln & Bricks",
        },
      ],
      signalEdges: [],
      carts: [],
    } satisfies ResearchDayFrame;

    expect(policyMetricStats(mockFrame, "policies")).toEqual({ min: 3, avg: 4.5, max: 6, total: 9 });
    expect(policyMetricStats(mockFrame, "firings")).toEqual({ min: 4, avg: 7, max: 10, total: 14 });
    expect(filterAgents(mockFrame.agents, "brick").map((a) => a.seat)).toEqual(["S01"]);
    expect(filterAgents(mockFrame.agents, "agent-1").map((a) => a.seat)).toEqual(["S00"]);
    expect(splitViewTags("policies", 18)).toEqual({ left: "City · Day 18", right: "Policies · Day 18" });
    expect(splitViewTags("city", 18)).toEqual({ left: "City · Day 18", right: "Policies · Day 18" });
    expect(zoomTierLabel("street")).toBe("Street");
    expect(zoomTierLabel("district")).toBe("District");
    expect(zoomTierLabel("macro")).toBe("Regional Map");

    const badges = policyCircuitBadges({
      id: "p1", seat: "S18", name: "supply_agent20", version: 1, orderIndex: 0,
      whenText: "Agent-20/cloth_needed", doText: "give 20 cloth to Agent-20", elseText: "",
      paused: false, firedToday: 2, refusedToday: 0, loopPassesToday: 1, outcomeToday: "applied",
      inwardSignals: [{ ownerSeat: "S19", signalName: "cloth_needed", mode: "sig", valueText: "true" }],
      outwardBroadcasts: [{ kind: "signal", name: "sent_cloth", targetSeats: ["S19"], summary: "sent_cloth = true" }],
      actions: [
        { verb: "-", summary: "its wine - need", executedToday: false },
        { verb: "<=", summary: "<= var(surplus) 0", executedToday: false },
        { verb: "give", targetSeat: "S19", good: "cloth", qty: 20, summary: "give 20 cloth", executedToday: true },
      ],
    });
    expect(badges).toEqual({ inCount: 1, crossIn: true, outCount: 1, crossOut: true, actCount: 1, crossAct: true });
    expect(cleanPolicyActions([
      { verb: "-", summary: "a - b", executedToday: false },
      { verb: "deliver", targetSeat: "castle", good: "wine", qty: 5, summary: "deliver 5 wine", executedToday: true },
    ]).map((a) => a.verb)).toEqual(["deliver"]);

    // Floating nameplates stay clear of HUD rails, legends, inspector, and bottom bar
    expect(isLabelInHudSafeZone({ x: 75, y: 200, visible: true }, 1440, 900, { hasLegend: false, hasInspector: false })).toBe(false);
    expect(isLabelInHudSafeZone({ x: 600, y: 400, visible: true }, 1440, 900, { hasLegend: true, hasInspector: true })).toBe(true);
    expect(isLabelInHudSafeZone({ x: 1200, y: 300, visible: true }, 1440, 900, { hasLegend: false, hasInspector: true })).toBe(false);

    // Cities: Skylines UI Polish: 4-zone Building Mix + average levels, Tabbed Policies filter, & Trade Commodity Mix
    const mix = buildingMixFromRoles({
      house: { role: "house", count: 10, maxLevel: 3, working: 10, starved: 0, idle: 0, pending: 0 },
      bakery: { role: "bakery", count: 4, maxLevel: 2, working: 4, starved: 0, idle: 0, pending: 0 },
      farm: { role: "farm", count: 6, maxLevel: 1, working: 6, starved: 0, idle: 0, pending: 0 },
      "guild hall": { role: "guild hall", count: 2, maxLevel: 3, working: 2, starved: 0, idle: 0, pending: 0 },
    });
    expect(mix.map((z) => [z.zone, z.count, z.avgLevel])).toEqual([
      ["core", 10, 3],
      ["workshop", 4, 2],
      ["extractor", 6, 1],
      ["guild", 2, 3],
    ]);

    const pCross = {
      id: "p1", seat: "S00", name: "supply", version: 1, orderIndex: 0, whenText: "", doText: "", elseText: "",
      paused: false, firedToday: 2, refusedToday: 0, loopPassesToday: 1, outcomeToday: "applied" as const,
      importRef: "Agent-2/p1",
      inwardSignals: [{ ownerSeat: "S01", signalName: "need", mode: "sig", valueText: "true" }],
      outwardBroadcasts: [],
      actions: [{ verb: "give", targetSeat: "S01", good: "bread", qty: 5, summary: "give 5 bread", executedToday: true }],
    };
    const pRefused = {
      id: "p2", seat: "S00", name: "build_fail", version: 1, orderIndex: 1, whenText: "", doText: "", elseText: "",
      paused: false, firedToday: 0, refusedToday: 1, loopPassesToday: 0, outcomeToday: "refused" as const,
      inwardSignals: [], outwardBroadcasts: [], actions: [],
    };
    expect(filterPoliciesByTab([pCross, pRefused], "cross").map((p) => p.id)).toEqual(["p1"]);
    expect(filterPoliciesByTab([pCross, pRefused], "active").map((p) => p.id)).toEqual(["p1"]);
    expect(filterPoliciesByTab([pCross, pRefused], "refused").map((p) => p.id)).toEqual(["p2"]);
    expect(filterPoliciesByTab([pCross, pRefused], "imported").map((p) => p.id)).toEqual(["p1"]);

    const cm = commodityMixOf([
      { id: "c1", fromSeat: "S00", toSeat: "S01", toKind: "agent", good: "bricks", qty: 120, by: "policy", label: "bricks" },
      { id: "c2", fromSeat: "S00", toSeat: "castle", toKind: "castle", good: "bread", qty: 30, by: "hand", label: "bread" },
    ], "policy");
    expect(cm.policyPct).toBe(50);
    expect(cm.totalQty).toBe(120);
    expect(cm.slices.map((s) => s.label)).toEqual(["bricks"]);

    // Trade pie rollup sums 100% identically to total via slate "other" bucket
    const rolled = rollupPieSlices([
      { label: "bricks", value: 2533, color: "#c04b38" },
      { label: "bread", value: 1394, color: "#d99b26" },
      { label: "cloth", value: 1057, color: "#7c3aed" },
      { label: "wine", value: 684, color: "#9d174d" },
      { label: "grain", value: 653, color: "#eab308" },
      { label: "timber", value: 609, color: "#92400e" },
      { label: "flax", value: 300, color: "#0284c7" },
      { label: "clay", value: 239, color: "#ea580c" },
    ], 6);
    expect(rolled.length).toBe(6);
    expect(rolled[5]).toEqual({ label: "other", value: 1148, color: "#64748b" });
    expect(rolled.reduce((s, x) => s + x.value, 0)).toBe(7469);

    // Building Inspector related-policy matcher: exact role matching with zero substring false positives
    const mkPol = (id: string, whenText: string, doText: string, targetRole?: "house" | "great house" | "winery" | "farm" | "guild hall", summary = "") => ({
      id, seat: "S00", name: id, version: 1, orderIndex: 0, whenText, doText, elseText: "",
      paused: false, firedToday: 1, refusedToday: 0, loopPassesToday: 1, outcomeToday: "applied" as const,
      inwardSignals: [], outwardBroadcasts: [],
      actions: targetRole || summary ? [{ verb: "build", targetRole, summary, executedToday: true }] : [],
    });
    const roleAgent = {
      policies: [
        mkPol("p_house_plain", "house_count < 10", "build house"),
        mkPol("p_great_house", "great_house_count < 3", "build great house"),
        mkPol("p_warehouse_false", "warehouse_full", "deliver grain to storehouse"),
        mkPol("p_farm_false", "farmer_ready", "expand farmhouse"),
        mkPol("p_farm_true", "grain < 40", "upgrade farms"),
        mkPol("p_winery_typed", "coin > 50", "expand production", "winery", "expand"),
        mkPol("p_bakery_plural", "bread < 20", "upgrade bakeries"),
        mkPol("p_guild_snake", "guild_hall < 4", "build guild_hall"),
      ],
    };
    expect(policiesRelatedToRole(roleAgent, "house").map((p) => p.id)).toEqual(["p_house_plain"]);
    expect(policiesRelatedToRole(roleAgent, "great house").map((p) => p.id)).toEqual(["p_great_house"]);
    expect(policiesRelatedToRole(roleAgent, "farm").map((p) => p.id)).toEqual(["p_farm_true"]);
    expect(policiesRelatedToRole(roleAgent, "winery").map((p) => p.id)).toEqual(["p_winery_typed"]);
    expect(policiesRelatedToRole(roleAgent, "bakery").map((p) => p.id)).toEqual(["p_bakery_plural"]);
    expect(policiesRelatedToRole(roleAgent, "guild hall").map((p) => p.id)).toEqual(["p_guild_snake"]);

    // Round 10: Precision timeline scrub ratio, deterministic agent leaderboard ranking, & city economy aggregation
    expect(dayFromScrubRatio(0, 100)).toBe(1);
    expect(dayFromScrubRatio(1, 100)).toBe(100);
    expect(dayFromScrubRatio(-0.4, 100)).toBe(1);
    expect(dayFromScrubRatio(1.5, 100)).toBe(100);
    expect(dayFromScrubRatio(0.5, 100)).toBe(51);
    expect(dayFromScrubRatio(0.5, 1)).toBe(1);

    const rankedWealth = rankAgentsByMetric(mockFrame.agents, "wealth");
    expect(rankedWealth.map((r) => [r.rank, r.agent.seat, r.value])).toEqual([
      [1, "S01", 3400],
      [2, "S00", 1200],
    ]);
    expect(rankedWealth[0]!.barPct).toBe(100);
    expect(rankedWealth[0]!.sharePct).toBeCloseTo((3400 / 4600) * 100, 3);

    const rankedPolicies = rankAgentsByMetric(mockFrame.agents, "policies");
    expect(rankedPolicies.map((r) => r.agent.seat)).toEqual(["S01", "S00"]);

    const econFrame: ResearchDayFrame = {
      ...mockFrame,
      castle: { level: 3, monumentsBuilt: ["Great House", "Great House"], monumentsInProgress: [], openOrders: 4, openTraders: 2 },
      agents: [
        { ...mockFrame.agents[0]!, stock: { bread: 40, bricks: 25 } },
        { ...mockFrame.agents[1]!, stock: { bread: 10, wine: 15 } },
      ],
      carts: [
        { id: "c1", fromSeat: "S00", toSeat: "castle", toKind: "castle", good: "bricks", qty: 200, by: "policy", label: "bricks" },
        { id: "c2", fromSeat: "S01", toSeat: "S00", toKind: "agent", good: "wine", qty: 50, by: "hand", label: "wine" },
      ],
    };
    const econ = aggregateCityEconomy(econFrame);
    expect(econ.score).toBe(50000);
    expect(econ.totalWealth).toBe(4600);
    expect(econ.totalCoin).toBe(300);
    expect(econ.totalWorkers).toBe(20);
    expect(econ.castleLevel).toBe(3);
    expect(econ.monumentsBuiltCount).toBe(2);
    expect(econ.policyAutomationPct).toBe(50);
    expect(econ.totalGoodsMovedToday).toBe(250);
    expect(econ.stockpiles.find((g) => g.good === "bread")?.qty).toBe(50);
    expect(econ.stockpiles.find((g) => g.good === "wine")?.qty).toBe(15);
    expect(econ.tradeGoodsToday.map((g) => [g.good, g.qty])).toEqual([["bricks", 200], ["wine", 50]]);
    // Safe-zone hides nameplates when Scores/Stats modal is open or inside the taller bottom dock
    expect(isLabelInHudSafeZone({ x: 600, y: 400, visible: true }, 1440, 900, { hasLegend: false, hasInspector: false, hasModal: true })).toBe(false);
    expect(isLabelInHudSafeZone({ x: 600, y: 820, visible: true }, 1440, 900, { hasLegend: false, hasInspector: false })).toBe(false);

    // Sprint 2 (G-C1): Full-screen 0%..100% Curtain ratio clamping, URL cartFilter/splitRatio parsing, & stable selected cart resolution
    expect(clampSplitRatio(0.5)).toBe(0.5);
    expect(clampSplitRatio(0.05)).toBe(0.05);
    expect(clampSplitRatio(0.95)).toBe(0.95);
    expect(clampSplitRatio(-0.2)).toBe(0);
    expect(clampSplitRatio(1.4)).toBe(1);
    expect(clampSplitRatio(Number.NaN)).toBe(0.5);

    const parsedR14 = initialObservatoryStateFromSearch("?prototype=1&split=1&splitRatio=0.62&cartFilter=policy");
    expect(parsedR14.splitCompare).toBe(true);
    expect(parsedR14.splitRatio).toBe(0.62);
    expect(parsedR14.cartFilter).toBe("policy");

    const cartTrip = { id: "d71-cart-7", fromSeat: "S06", toSeat: "S03", toKind: "agent" as const, good: "wine", qty: 42, by: "policy" as const, label: "wine" };
    const snap = { cart: cartTrip, dayCaptured: 71 };
    expect(resolveSelectedCartState("d71-cart-7", { day: 71, carts: [cartTrip] }, snap, true)).toEqual({
      cart: cartTrip,
      status: "active",
      dayCaptured: 71,
    });
    // Day advances to 72 with different carts: NEVER mutates into another shipment; reports in_transit or completed
    const otherCart = { id: "d72-cart-1", fromSeat: "S00", toSeat: "castle", toKind: "castle" as const, good: "bricks", qty: 99, by: "policy" as const, label: "bricks" };
    expect(resolveSelectedCartState("d71-cart-7", { day: 72, carts: [otherCart] }, snap, true)).toEqual({
      cart: cartTrip,
      status: "in_transit",
      dayCaptured: 71,
    });
    expect(resolveSelectedCartState("d71-cart-7", { day: 73, carts: [otherCart] }, snap, false)).toEqual({
      cart: cartTrip,
      status: "completed",
      dayCaptured: 71,
    });
    expect(resolveSelectedCartState(null, { day: 73, carts: [otherCart] }, snap, false)).toBeNull();

    // Round 17: Sleep rename, Social Feed, Speech Bubble non-overlap pruning, Signal Layer counts, Wealth Composition & MMORPG Home/Archetype
    expect(splitViewTags("awake", 68)).toEqual({ left: "City · Day 68", right: "Sleep · Day 68" });
    expect(deriveArchetypeFromRoles({ guildHallCount: 3, roles: {} as never })).toBe("Grand Guildmaster");
    expect(deriveHomeBuildingFromRoles({ totalBuildings: 1200, guildHallCount: 4, maxHouseLevel: 4, roles: {} as never })).toEqual({
      name: "Sovereign Ziggurat",
      kind: "ziggurat",
    });

    const socialFrame: ResearchDayFrame = {
      ...econFrame,
      day: 68,
      boardPosts: [
        { seat: "S00", displayName: "Agent-1", version: 4, text: "Trading bricks for wine", readers: ["S01"], updatedToday: true, day: 68 },
      ],
      messages: [
        { id: "m1", day: 68, from: "S01", to: ["S00"], broadcast: false, text: "Sending 20 wine now", byPolicy: false, delivery: { S00: "shown" } },
        { id: "m2", day: 60, from: "S00", to: [], broadcast: true, text: "Old broadcast", byPolicy: true, delivery: {} },
      ],
      signalEdges: [
        { fromSeat: "S19", toSeat: "S18", signals: ["s2"], activeToday: true, broken: false, kind: "signal" },
        { fromSeat: "S01", toSeat: "S00", signals: ["listing"], activeToday: true, broken: false, kind: "market" },
        { fromSeat: "S00", toSeat: "castle", signals: ["orders"], activeToday: true, broken: false, kind: "order" },
        { fromSeat: "S01", toSeat: "harbor", signals: ["trader_open"], activeToday: true, broken: false, kind: "trader" },
      ],
      ledgerTotals: { coin: 600, debt: 0, stock: 1400, escrow: 200, buildings: 7800, computeSurplus: 0, publicWorks: 0 },
    };
    expect(buildSocialFeed(socialFrame, "all").length).toBe(3);
    expect(buildSocialFeed(socialFrame, "posts").map((e) => e.kind)).toEqual(["post"]);
    expect(buildSocialFeed(socialFrame, "today").length).toBe(2);

    const prunedBubbles = filterSpeechBubbles([
      { seat: "S00", displayName: "Agent-1", text: "Hello", toLabel: "→ All", kind: "broadcast", byPolicy: false, day: 68, isToday: true, moreCount: 0, x: 640, y: 360, visible: true, colorCss: "#c04b38" },
      { seat: "S01", displayName: "Agent-2", text: "Overlap", toLabel: "→ Agent-1", kind: "direct", byPolicy: false, day: 68, isToday: true, moreCount: 0, x: 650, y: 365, visible: true, colorCss: "#39629c" },
      { seat: "S02", displayName: "Agent-3", text: "Far away", toLabel: "Board", kind: "post", byPolicy: false, day: 68, isToday: true, moreCount: 0, x: 960, y: 500, visible: true, colorCss: "#527d3b" },
    ], 1440, 900, { hasLegend: false, hasInspector: false, leftRailWidth: 110 });
    expect(prunedBubbles.map((b) => b.seat)).toEqual(["S00", "S02"]);

    const sc = signalLayerCounts(socialFrame);
    expect(sc).toMatchObject({ totalEdges: 4, activeEdges: 4, direct: 1, market: 1, orders: 1, traders: 1, broken: 0 });

    const wc = wealthCompositionOf(socialFrame);
    expect(wc.find((s) => s.id === "buildings")?.pct).toBeCloseTo(78, 1);
    expect(wc.reduce((sum, s) => sum + s.pct, 0)).toBeCloseTo(100, 1);

    // Round 18 & 19: 100%-reconciled Gross Wealth bar (Compute Surplus separate), true 3-decade Log10 axis,
    // exact clean Day ticks, high-contrast palette, full policy humanization, double-ellipsis cleanup,
    // targeted Speech Bubble message focus, Guild Hall portrait safeguard, & Split seam label safety
    const fullScoreFrame: ResearchDayFrame = {
      ...socialFrame,
      score: 13_780_860,
      ledgerTotals: {
        buildings: 6_000_000,
        stock: 5_100_000,
        coin: 638_500,
        debt: 0,
        escrow: 200_000,
        computeSurplus: 1_586,
        publicWorks: 1_845_300,
      },
    };
    const wcFull = wealthCompositionOf(fullScoreFrame);
    expect(wcFull.find((s) => s.id === "publicWorks")?.value).toBe(1_845_300);
    expect(wcFull.find((s) => s.id === "compute")).toBeUndefined(); // Compute Surplus is separate from Gross Wealth bar!
    expect(wcFull.reduce((sum, s) => sum + s.value, 0)).toBe(13_783_800);
    expect(wcFull.reduce((sum, s) => sum + s.pct, 0)).toBeCloseTo(100, 3);

    // True 3-decade Log10 share-of-peak mapping: 100% -> 1, 10% -> 2/3, 1% -> 1/3, 0.1% -> 0
    expect(trendLogTransform(1000, 1000)).toBeCloseTo(1, 5);
    expect(trendLogTransform(100, 1000)).toBeCloseTo(2 / 3, 5);
    expect(trendLogTransform(10, 1000)).toBeCloseTo(1 / 3, 5);
    expect(trendLogTransform(1, 1000)).toBeCloseTo(0, 5);
    expect(trendLogTransform(476, 614)).toBeGreaterThan(0.95);
    expect(trendLogTransform(476, 614)).toBeLessThan(1);

    expect(niceDayTicks(1, 100)).toEqual([1, 20, 40, 60, 80, 100]);
    expect(niceDayTicks(1, 30)).toEqual([1, 5, 10, 15, 20, 25, 30]);
    expect(commodityColor("grain")).toBe("#facc15");
    expect(commodityColor("timber")).toBe("#15803d");
    expect(commodityColor("furniture")).toBe("#06b6d4");
    expect(commodityColor("cloth")).toBe("#1e3a8a");
    expect(commodityColor("wine")).toBe("#c026d3");
    const tenGoods = ["grain", "bread", "clay", "bricks", "timber", "furniture", "flax", "cloth", "wine", "coin"];
    const tenHexes = tenGoods.map((g) => commodityColor(g));
    expect(new Set(tenHexes).size).toBe(10);

    // Exact CIE ΔE2000 (Sharma, Wu, Dalal 2005) pairwise perceptual distinctness across all 10 commodity colors (45 pairs >= 20.0)
    const hexToLab = (hex: string): [number, number, number] => {
      const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
      if (!m) throw new Error(`Invalid hex: ${hex}`);
      const n = parseInt(m[1]!, 16);
      const lin = (c: number) => {
        const s = c / 255;
        return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      const r = lin((n >> 16) & 255);
      const g = lin((n >> 8) & 255);
      const b = lin(n & 255);
      const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
      const y = (0.2126729 * r + 0.7151522 * g + 0.0721750 * b) / 1.00000;
      const z = (0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / 1.08883;
      const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
      const fx = f(x), fy = f(y), fz = f(z);
      return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
    };
    const deltaE2000 = (lab1: [number, number, number], lab2: [number, number, number]): number => {
      const [L1, a1, b1] = lab1;
      const [L2, a2, b2] = lab2;
      const deg = (r: number) => (r * 180) / Math.PI;
      const rad = (d: number) => (d * Math.PI) / 180;
      const C1 = Math.hypot(a1, b1);
      const C2 = Math.hypot(a2, b2);
      const Cbar = (C1 + C2) / 2;
      const Cbar7 = Math.pow(Cbar, 7);
      const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + Math.pow(25, 7))));
      const a1p = (1 + G) * a1;
      const a2p = (1 + G) * a2;
      const C1p = Math.hypot(a1p, b1);
      const C2p = Math.hypot(a2p, b2);
      const hp = (ap: number, b: number) => (ap === 0 && b === 0 ? 0 : (deg(Math.atan2(b, ap)) + 360) % 360);
      const h1p = hp(a1p, b1);
      const h2p = hp(a2p, b2);
      const dLp = L2 - L1;
      const dCp = C2p - C1p;
      let dhp = 0;
      if (C1p * C2p !== 0) {
        const diff = h2p - h1p;
        dhp = Math.abs(diff) <= 180 ? diff : diff > 180 ? diff - 360 : diff + 360;
      }
      const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(rad(dhp / 2));
      const Lbarp = (L1 + L2) / 2;
      const Cbarp = (C1p + C2p) / 2;
      let hbarp = h1p + h2p;
      if (C1p * C2p !== 0) {
        if (Math.abs(h1p - h2p) <= 180) hbarp = (h1p + h2p) / 2;
        else hbarp = h1p + h2p < 360 ? (h1p + h2p + 360) / 2 : (h1p + h2p - 360) / 2;
      }
      const T = 1
        - 0.17 * Math.cos(rad(hbarp - 30))
        + 0.24 * Math.cos(rad(2 * hbarp))
        + 0.32 * Math.cos(rad(3 * hbarp + 6))
        - 0.20 * Math.cos(rad(4 * hbarp - 63));
      const dTheta = 30 * Math.exp(-Math.pow((hbarp - 275) / 25, 2));
      const Cbarp7 = Math.pow(Cbarp, 7);
      const RC = 2 * Math.sqrt(Cbarp7 / (Cbarp7 + Math.pow(25, 7)));
      const Lbarp50 = Lbarp - 50;
      const SL = 1 + (0.015 * Lbarp50 * Lbarp50) / Math.sqrt(20 + Lbarp50 * Lbarp50);
      const SC = 1 + 0.045 * Cbarp;
      const SH = 1 + 0.015 * Cbarp * T;
      const RT = -Math.sin(rad(2 * dTheta)) * RC;
      return Math.sqrt(
        Math.pow(dLp / SL, 2)
        + Math.pow(dCp / SC, 2)
        + Math.pow(dHp / SH, 2)
        + RT * (dCp / SC) * (dHp / SH),
      );
    };
    const labs = tenHexes.map(hexToLab);
    let minPairwiseDeltaE2000 = Infinity;
    for (let i = 0; i < labs.length; i++) {
      for (let j = i + 1; j < labs.length; j++) {
        const de = deltaE2000(labs[i]!, labs[j]!);
        if (de < minPairwiseDeltaE2000) minPairwiseDeltaE2000 = de;
      }
    }
    expect(minPairwiseDeltaE2000).toBeGreaterThanOrEqual(20.0);

    expect(humanizePolicyName("expand")).toBe("Expand");
    expect(humanizePolicyName("castle_furniture")).toBe("Castle Furniture");
    expect(humanizeIdentifier("policy: castle_furniture")).toBe("Policy: Castle Furniture");
    expect(humanizeIdentifier("Policy expand (applied)")).toBe("Policy Expand (applied)");
    expect(humanizeIdentifier("keep_bread_stock fired")).toBe("Keep Bread Stock fired");
    expect(cleanEllipsis("cover h......")).toBe("cover h…");
    expect(cleanEllipsis("sending 6 coin...")).toBe("sending 6 coin…");
    expect(findMessageIdForBubble(socialFrame, {
      seat: "S01",
      day: 68,
      kind: "direct",
      text: "Sending 20 wine…",
    })).toBe("m1");
    expect(findMessageIdForBubble(socialFrame, {
      seat: "S00",
      day: 68,
      kind: "post",
      text: "Trading bricks for wine",
    })).toBe("board:S00");
    expect(pluralize(1, "reader")).toBe("1 reader");
    expect(pluralize(4, "reader")).toBe("4 readers");
    expect(pluralize(1, "upgrade")).toBe("1 upgrade");
    expect(pluralize(2, "build")).toBe("2 builds");

    expect(deriveHomeBuildingFromRoles({
      homeBuildingName: "Townhouse L2",
      homeBuildingKind: "house",
      guildHallCount: 1,
      totalBuildings: 18,
      maxHouseLevel: 2,
      roles: { "guild hall": { role: "guild hall", count: 1, maxLevel: 2, working: 1, starved: 0, idle: 0, pending: 0 } } as never,
    })).toEqual({ name: "Guild Hall L2", kind: "guild" });

    // Split seam safety clips labels within 58px of the vertical Split divider (prevents half-sliced "HARB")
    expect(isLabelInHudSafeZone({ x: 715, y: 400, visible: true }, 1440, 900, {
      hasLegend: false,
      hasInspector: false,
      splitDividerX: 720,
    })).toBe(false);
    expect(isLabelInHudSafeZone({ x: 620, y: 400, visible: true }, 1440, 900, {
      hasLegend: false,
      hasInspector: false,
      splitDividerX: 720,
    })).toBe(true);

    // Round 21: ERiDU v11 model branding, human run display, Archive filter/sort, delivery labels & strict edge-clip nameplate safety
    expect(isLabelInHudSafeZone({ x: 35, y: 785, visible: true }, 1440, 900, { hasLegend: false, hasInspector: false })).toBe(false);
    expect(isLabelInHudSafeZone({ x: 415, y: 290, visible: true }, 1440, 900, { hasLegend: true, hasInspector: false })).toBe(false);

    expect(formatDeliveryLabel("shown", false, false)).toBe("Read");
    expect(formatDeliveryLabel("queued", false, false)).toBe("Pending");
    expect(formatDeliveryLabel("shown", true, false)).toBe("Verified");
    expect(formatDeliveryLabel(undefined, false, true)).toBe("Broadcast");

    // Round 22/23: 30-day AfterlifeRegime badges, unified countRuns, true median, trajectory pointer mapping, BibTeX & canonical URLs
    expect(formatCompact(614_500)).toBe("615k");
    expect(formatCompact(519_200_000)).toBe("519M");
    expect(fmtStat(28_440, { exact: true })).toBe("28,440");
    expect(fmtStat(10_000)).toBe("10k");

    expect(formatRegimeBadge("accelerating", 400)).toEqual({ label: "Accelerating", cls: "reg-compound" });
    expect(formatRegimeBadge("linear", 400)).toEqual({ label: "Near-Linear", cls: "reg-steady" });
    expect(formatRegimeBadge("decelerating", 400)).toEqual({ label: "Decelerating", cls: "reg-decay" });
    expect(formatRegimeBadge("reversal", 400)).toEqual({ label: "Reversal", cls: "reg-stalled" });
    expect(formatRegimeBadge("stalled", 163)).toEqual({ label: "Stalled D163", cls: "reg-stalled" });
    expect(formatRegimeBadge("incomplete", 210)).toEqual({ label: "Incomplete · Last recorded D210", cls: "reg-undef" });

    // Round 26/28: Single authoritative resolveMachineDayDisplay across ok / error / missing (zero catalogFinalScore leak on error!)
    const errDisp = resolveMachineDayDisplay({ status: "error", series: null, error: "HTTP 500" }, 250, 13_780_860, 519_490_949);
    expect(errDisp.status).toBe("error");
    expect(errDisp.dayScore).toBeNull();
    expect(errDisp.dayScoreText).toBe("—");
    expect(errDisp.d100BaseScore).toBe(13_780_860);
    expect(errDisp.catalogFinalScore).toBeNull();
    const missDisp = resolveMachineDayDisplay({ status: "missing", series: null }, 250, 13_780_860, null);
    expect(missDisp.status).toBe("missing");
    expect(missDisp.dayScoreText).toBe("—");
    expect(missDisp.errorMessage).toContain("No post-agent continuation");
    const okDisp = resolveMachineDayDisplay({
      status: "ok",
      series: {
        runName: "astra-castle-n20-01",
        targetDay: 400,
        lastDay: 400,
        stalledAtCeiling: false,
        stallVerified: false,
        d100Score: 13_780_860,
        d399Score: 516_800_000,
        lastScore: 519_490_949,
        multToEnd: 37.7,
        gainD101: 1_000_000,
        gainPreEnd: 2_610_000,
        earlyMeanGain: 1_000_000,
        lateMeanGain: 2_500_000,
        accelRatio: 2.5,
        regime: "accelerating",
        points: [
          { day: 249, score: 247_000_000, dailyGain: 2_000_000 },
          { day: 250, score: 249_100_715, dailyGain: 2_100_715 },
        ],
      },
    }, 250, 13_780_860, 519_490_949);
    expect(okDisp.status).toBe("ok");
    expect(okDisp.dayScore).toBe(249_100_715);
    expect(okDisp.dayScoreText).toBe("249M");
    expect(formatRegimeBadge("undefined", 400)).toEqual({ label: "Undefined", cls: "reg-undef" });
    expect(formatRegimeBadge("none", null)).toEqual({ label: "—", cls: "reg-none" });

    // True even-n median (Astra N=3 2-seed cell = average of middle two, NEVER upper element!)
    expect(computeMedian([61_300, 394_500])).toBe(227_900);
    expect(computeMedian([10, 40, 20])).toBe(20);

    // Unified Trajectory 1->400 pointer day mapping (clicking ~62.4% of 1..400 hits Day 250, NOT Day 63!)
    expect(trajectoryDayFromRatio((250 - 1) / (400 - 1), 1, 400)).toBe(250);
    expect(trajectoryDayFromRatio((50 - 1) / (100 - 1), 1, 100)).toBe(50);

    // Global log scale bar width never depends on filter subset
    expect(globalLogBarPct(100, 100, 10_000_000)).toBeCloseTo(4, 1);
    expect(globalLogBarPct(10_000_000, 100, 10_000_000)).toBeCloseTo(100, 1);
    expect(globalLogBarPct(100_000, 100, 10_000_000)).toBeCloseTo(60, 1);

    // Exact Gini & Top-1 share
    const equalDist = computeGiniAndTopShare([100, 100, 100, 100]);
    expect(equalDist.gini).toBeCloseTo(0, 5);
    expect(equalDist.top1SharePct).toBeCloseTo(25, 3);
    const skewDist = computeGiniAndTopShare([0, 0, 0, 1000]);
    expect(skewDist.gini).toBeCloseTo(0.75, 4);
    expect(skewDist.top1SharePct).toBeCloseTo(100, 3);

    // Canonical URL deep-link parsing & serialization (?run=&era=&day=&lens=&panel=&agent=&zoom=&split=)
    const deep = initialObservatoryStateFromSearch("?run=astra-castle-n20-01&era=machine&day=250&lens=signals&agent=Agent-20");
    expect(deep.sourceId).toBe("runs/astra-castle-n20-01/export");
    expect(deep.day).toBe(100);
    expect(deep.view).toBe("signals");
    expect(deep.selectedSeat).toBe("S19");
    expect(initialPanelAndEraFromSearch("?run=astra-castle-n20-01&era=machine&day=250")).toEqual({
      panel: "none",
      era: "machine",
      machineDay: 250,
    });
    expect(initialPanelAndEraFromSearch("?panel=findings")).toEqual({
      panel: "findings",
      era: "swarm",
      machineDay: null,
    });
    expect(initialPanelAndEraFromSearch("?view=findings").panel).toBe("findings");
    expect(initialObservatoryStateFromSearch("?run=synthetic:100").sourceId).toBe("synthetic:n100");
    expect(buildDeepLinkUrl("/", { run: "astra-castle-n20-01", era: "machine", day: 250, lens: "signals", panel: "economy", agent: "S19" }))
      .toBe("/?run=astra-castle-n20-01&era=machine&day=250&lens=signals&panel=economy&agent=S19");

    const bib = buildBibtexCitation({ runName: "astra-castle-n20-01", title: "GPT-6.2 Astra · Castle", modelId: "gpt-6.2-astra", seed: "01", day: 100, score: 13_780_860 });
    expect(bib).toContain("@misc{eridu_v11_astra_castle_n20_01");
    expect(bib).toContain("version = {v13.0.0}");
    expect(bib).toContain("unpinned");

    const prov = buildFullProvenanceText({
      runName: "astra-castle-n20-01",
      title: "GPT-6.2 Astra",
      labName: "OpenAI",
      rawModel: "gpt-6.2-astra",
      agents: 20,
      days: 100,
      day: 100,
      score: 13_780_860,
    });
    expect(prov).toContain("Unpinned (live alias");

    expect(formatDistrictCompass(0, 0)).toBe("Central Plaza · (0, 0)");
    expect(formatDistrictCompass(-1, 0)).toBe("W District · (-1, 0)");
    expect(rulerPortraitForAgent({ archetype: "Master Vintner", specialization: "Winery & Trade", roles: {} as never, guildHallCount: 1, totalBuildings: 50 }).src)
      .toBe("/brand/rulers/vintner.png");
    expect(rulerPortraitForAgent({ archetype: "Master Weaver", specialization: "Flax & Cloth", roles: {} as never, guildHallCount: 1, totalBuildings: 50 }).src)
      .toBe("/brand/rulers/weaver.png");
    expect(rulerPortraitForAgent({ archetype: "Master Mason", specialization: "Clay & Bricks", roles: {} as never, guildHallCount: 1, totalBuildings: 50 }).src)
      .toBe("/brand/rulers/mason.png");
    expect(plainEnglishPolicySummary({
      id: "p1", seat: "S00", name: "deliver_bread", version: 1, orderIndex: 0, whenText: "order open", doText: "deliver bread", elseText: "",
      paused: false, firedToday: 1, refusedToday: 0, loopPassesToday: 1, outcomeToday: "applied",
      inwardSignals: [], outwardBroadcasts: [],
      actions: [{ verb: "deliver", targetSeat: "castle", good: "bread", qty: 10, summary: "deliver 10 bread", executedToday: true }],
    })).toContain("Delivers bread to the Castle");
    expect(plainEnglishPolicySummary({
      id: "p2", seat: "S00", name: "staff_priority", version: 1, orderIndex: 1, whenText: "always", doText: "priority(bakery, farm)", elseText: "",
      paused: false, firedToday: 1, refusedToday: 0, loopPassesToday: 1, outcomeToday: "applied",
      inwardSignals: [], outwardBroadcasts: [],
      actions: [],
    })).toContain("Prioritizes staffing");
    expect(plainEnglishPolicySummary({
      id: "p3", seat: "S00", name: "list_wine", version: 1, orderIndex: 2, whenText: "wine > 20", doText: "list wine at 12", elseText: "",
      paused: false, firedToday: 1, refusedToday: 0, loopPassesToday: 1, outcomeToday: "applied",
      inwardSignals: [], outwardBroadcasts: [],
      actions: [],
    })).toContain("Lists wine on the market at 12 coin");
    expect(plainEnglishPolicySummary({
      id: "p4", seat: "S00", name: "finish_watchtower", version: 1, orderIndex: 3, whenText: "", doText: "build watchtower", elseText: "",
      paused: false, firedToday: 0, refusedToday: 0, loopPassesToday: 0, outcomeToday: "idle",
      inwardSignals: [], outwardBroadcasts: [],
      actions: [{ verb: "build", targetSeat: "S00", summary: "build watchtower", executedToday: false }],
    })).toBe("Builds watchtower");
    const ghDeliver = plainEnglishPolicySummary({
      id: "p5", seat: "S00", name: "finish_great_house", version: 1, orderIndex: 4, whenText: "bricks > 20", doText: "deliver bricks great_house", elseText: "",
      paused: false, firedToday: 1, refusedToday: 0, loopPassesToday: 1, outcomeToday: "applied",
      inwardSignals: [], outwardBroadcasts: [],
      actions: [{ verb: "deliver", targetSeat: "castle", good: "bricks", qty: 20, summary: "deliver bricks", executedToday: true }],
    });
    const wtDeliver = plainEnglishPolicySummary({
      id: "p6", seat: "S00", name: "finish_watchtower", version: 1, orderIndex: 5, whenText: "furniture > 10", doText: "deliver furniture watchtower", elseText: "",
      paused: false, firedToday: 1, refusedToday: 0, loopPassesToday: 1, outcomeToday: "applied",
      inwardSignals: [], outwardBroadcasts: [],
      actions: [{ verb: "deliver", targetSeat: "castle", good: "furniture", qty: 10, summary: "deliver furniture", executedToday: true }],
    });
    expect(ghDeliver).toContain("Great House");
    expect(wtDeliver).toContain("Watchtower");
    expect(ghDeliver).not.toBe(wtDeliver);

    // Round 27/31: unconditional monument policies omit redundant "(always)" AND coin amounts format with thousands separators!
    const alwaysDeliver = plainEnglishPolicySummary({
      id: "p7", seat: "S00", name: "finish_watchtower", version: 1, orderIndex: 6, whenText: "always", doText: "deliver bread cloth watchtower", elseText: "",
      paused: false, firedToday: 1, refusedToday: 0, loopPassesToday: 1, outcomeToday: "applied",
      inwardSignals: [], outwardBroadcasts: [],
      actions: [{ verb: "deliver", targetSeat: "castle", good: "bread", qty: 10, summary: "deliver bread", executedToday: true }],
    });
    expect(alwaysDeliver).toBe("Delivers bread to finish Watchtower");
    expect(alwaysDeliver).not.toContain("(always)");
    const bigCoinList = plainEnglishPolicySummary({
      id: "p8", seat: "S00", name: "list_luxury", version: 1, orderIndex: 7, whenText: "wine > 10", doText: "list wine at 10000", elseText: "",
      paused: false, firedToday: 1, refusedToday: 0, loopPassesToday: 1, outcomeToday: "applied",
      inwardSignals: [], outwardBroadcasts: [],
      actions: [],
    });
    expect(bigCoinList).toBe("Lists wine on the market at 10,000 coin");

    expect(isVerifiedStallRun({ afterlifeRegime: "stalled", afterlifeStallVerified: false })).toBe(false);
    expect(isVerifiedStallRun({ afterlifeRegime: "stalled", afterlifeStallVerified: true })).toBe(true);
    expect(effectiveRunAfterlifeRegime({ afterlifeRegime: "stalled", afterlifeStallVerified: false })).toBe("incomplete");
    expect(formatRegimeBadge(effectiveRunAfterlifeRegime({ afterlifeRegime: "stalled", afterlifeStallVerified: false }), 130).label)
      .toBe("Incomplete · Last recorded D130");

    const openaiBrand = resolveModelBrand("gpt-6.2-astra", "astra-castle-n20-01");
    expect(openaiBrand.labId).toBe("openai");
    expect(openaiBrand.modelName).toBe("GPT-6.2 Astra");
    expect(openaiBrand.logoUrl).toBe("/brand/models/openai.svg");

    const claudeBrand = resolveModelBrand("claude-opus-5-5", "opus-castle-n20-01");
    expect(claudeBrand.labId).toBe("anthropic");
    expect(claudeBrand.logoUrl).toBe("/brand/models/claude-color.svg");

    const tmBrand = resolveModelBrand("thinkingmachines/inkling-2-small", "inkling-castle-n10-01");
    expect(tmBrand.labId).toBe("thinkingmachines");
    expect(tmBrand.logoUrl).toBe("/brand/models/thinkingmachines.svg");

    const disp = formatRunDisplay({ name: "astra-castle-n20-01", model: "gpt-6.2-astra", agents: 20, seed: "01", kind: "real" });
    expect(disp.title).toContain("GPT-6.2 Astra");
    expect(disp.isSmoke).toBe(false);

    const archiveRuns: RunOption[] = [
      { id: "r1", name: "astra-castle-n20-01", kind: "real", agents: 20, days: 100, status: "complete", modelId: "gpt-6.2-astra", finalScore: 13_800_000, mtime: 200 },
      { id: "r2", name: "opus-castle-n20-01", kind: "real", agents: 20, days: 100, status: "complete", modelId: "claude-opus-5-5", finalScore: 9_200_000, mtime: 300 },
      { id: "r3", name: "neon-smoke-n5-01", kind: "real", agents: 5, days: 5, status: "complete", modelId: "gemini-4-neon", finalScore: 1200, isSmoke: true, mtime: 400 },
      { id: "synthetic:n100", name: "Synthetic N=100", kind: "synthetic", agents: 100, days: 30, status: "benchmark" },
    ];
    expect(enrichRunOption(archiveRuns[0]!).labId).toBe("openai");
    expect(filterAndSortRuns(archiveRuns, { lab: "all", scale: "all", hideSmoke: true, search: "", sort: "score" }).map((r) => r.id))
      .toEqual(["r1", "r2", "synthetic:n100"]);
    expect(filterAndSortRuns(archiveRuns, { lab: "anthropic", scale: "20", hideSmoke: true, search: "", sort: "score" }).map((r) => r.id))
      .toEqual(["r2"]);
    expect(filterAndSortRuns(archiveRuns, { lab: "all", scale: "all", hideSmoke: false, search: "", sort: "newest" }).map((r) => r.id))
      .toEqual(["r3", "r2", "r1", "synthetic:n100"]);
    expect(filterAndSortRuns(archiveRuns, { lab: "all", scale: "all", hideSmoke: true, search: "neon", sort: "score" }).map((r) => r.id))
      .toEqual(["r3"]);

    // ONE unified countRuns() shared by Archive & Findings (smoke tests cleanly excluded from AI-lab count!)
    const unified = countRuns(archiveRuns);
    expect(unified.aiLabRuns.length).toBe(2);
    expect(unified.smokeRuns.length).toBe(1);
    expect(unified.benchmarkRuns.length).toBe(1);
    const archCounts = computeArchiveCounts(archiveRuns, 3, true);
    expect(archCounts).toEqual({
      recordedRuns: 2,
      aiLabRuns: 2,
      aiLabCount: 2,
      benchmarkCount: 1,
      smokeCount: 1,
      hiddenSmokeCount: 1,
      totalPool: 4,
      showing: 3,
    });
  });

  it("ROUND 28 CLOSURE: verified-stall publication exports, Sol dashed stroke, history-independent D100 posts, non-spamming Act I 500 cache & component-sum accounting", async () => {
    // 1. Verified-stall rule across ALL publication outputs (Findings CSV, Findings JSON, and copied provenance)
    expect(FINDINGS_CSV_HEADER).toContain("afterlife_stall_verified");
    const staleStallRun = enrichRunOption({
      id: "runs/stale-trunc-01/export",
      name: "stale-trunc-01",
      kind: "real",
      agents: 5,
      days: 100,
      status: "complete",
      modelId: "gpt-6.2-sol",
      finalScore: 185_000,
      afterlifeLastDay: 130,
      afterlifeLastScore: 220_000,
      afterlifeRegime: "stalled",
      afterlifeStallVerified: false,
    });
    expect(staleStallRun.dashArray).toBe("6 3");
    const astraRun = enrichRunOption({
      id: "runs/astra-castle-n20-01/export",
      name: "astra-castle-n20-01",
      kind: "real",
      agents: 20,
      days: 100,
      status: "complete",
      modelId: "gpt-6.2-astra",
      finalScore: 13_780_860,
    });
    expect(astraRun.dashArray).toBe("");

    expect(exportAfterlifeRegimeValue(staleStallRun)).toBe("incomplete_day_130");
    const csvRow = buildFindingsCsvRow(staleStallRun, "");
    expect(csvRow).toContain("incomplete_day_130,false");
    expect(csvRow.toLowerCase()).not.toContain("stalled");

    const jsonRec = buildFindingsJsonRecord(staleStallRun, "");
    expect(jsonRec.afterlifeRegime).toBe("incomplete_day_130");
    expect(jsonRec.afterlifeStallVerified).toBe(false);
    expect(jsonRec.afterlife_stall_verified).toBe(false);
    expect(JSON.stringify(jsonRec).toLowerCase()).not.toContain('"stalled"');

    const provStale = buildFullProvenanceText({
      runName: staleStallRun.name,
      title: staleStallRun.displayTitle,
      labName: staleStallRun.labName,
      rawModel: staleStallRun.rawModel,
      agents: 5,
      days: 100,
      day: 100,
      score: 185_000,
      afterlifeLastDay: 130,
      afterlifeLastScore: 220_000,
      afterlifeRegime: "stalled",
      afterlifeStallVerified: false,
    });
    expect(provStale).toContain("Incomplete · Last recorded D130");
    expect(provStale).not.toContain("Stalled D130");

    // Verified stall DOES export "stalled" + true
    const verifiedStallRun = enrichRunOption({
      ...staleStallRun,
      name: "neon-castle-n3-01",
      modelId: "gemini-4-neon",
      afterlifeLastDay: 163,
      afterlifeRegime: "stalled",
      afterlifeStallVerified: true,
    });
    expect(buildFindingsCsvRow(verifiedStallRun, "")).toContain("stalled,true");
    expect(buildFindingsJsonRecord(verifiedStallRun, "").afterlifeRegime).toBe("stalled");
    expect(buildFindingsJsonRecord(verifiedStallRun, "").afterlifeStallVerified).toBe(true);

    // 2. Real Astra Day 99 & Day 100: component-sum accounting (with snapshot.wealth stripped) + history-independent D100 board posts + zero Act I 500 spam!
    const fsModName = "node:" + "fs";
    const pathModName = "node:" + "path";
    const fs = (await import(/* @vite-ignore */ fsModName)) as {
      existsSync(p: string): boolean;
      readFileSync(p: string, enc: string): string;
    };
    const path = (await import(/* @vite-ignore */ pathModName)) as {
      resolve(...parts: string[]): string;
      join(...parts: string[]): string;
    };
    const cwd = ((globalThis as { process?: { cwd?: () => string; env?: Record<string, string | undefined> } }).process?.cwd?.()) ?? ".";
    const requireFixtures =
      (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.ERIDU_REQUIRE_FIXTURES === "1";
    const exportRoot = path.resolve(cwd, "..", "runs", "astra-castle-n20-01", "export", "observer");
    const manifestPath = path.join(exportRoot, "run_manifest.json");
    const hasLocalRuns = fs.existsSync(manifestPath);
    if (requireFixtures) {
      expect(hasLocalRuns, `ERIDU_REQUIRE_FIXTURES=1 set but missing real Astra manifest: ${manifestPath}`).toBe(true);
    }
    if (!hasLocalRuns) return;
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const snap99 = JSON.parse(fs.readFileSync(path.join(exportRoot, "snapshots", "day-099.json"), "utf8")) as Snapshot;
    const snap100 = JSON.parse(fs.readFileSync(path.join(exportRoot, "snapshots", "day-100.json"), "utf8")) as Snapshot;
    const rawEv99 = fs.readFileSync(path.join(exportRoot, "events", "day-099.jsonl"), "utf8");
    const rawEv100 = fs.readFileSync(path.join(exportRoot, "events", "day-100.jsonl"), "utf8");

    // 2a. Component-sum accounting proof with `snapshot.wealth` explicitly stripped!
    const origWealth = Math.round(snap100.wealth);
    const strippedSnap = { ...snap100, wealth: undefined } as unknown as Snapshot;
    const stubRun = { manifest, summary: [], delivery: {}, compute: {} } as unknown as Run;
    const strippedFrame = buildFrameFromRealDay(
      "runs/astra-castle-n20-01/export",
      "astra-castle-n20-01",
      stubRun,
      100,
      strippedSnap,
      null,
      [],
    );
    expect(strippedFrame.ledgerTotals?.totalWealth).toBe(origWealth);
    expect(strippedFrame.accountingDelta).toBe(0);

    // 2b. History-independent Day 100 boardPost.updatedToday (cold D100 === stepped D99 -> D100) AND non-spamming Act I 500 caching!
    const testRunId = "runs/r28-history-test/export";
    const fakeRun = {
      manifest: { ...manifest, run_id: "r28-history-test" },
      summary: [],
      delivery: {},
      compute: {},
      snapshot: async (d: number) => (d === 99 ? snap99 : snap100),
      dayEvents: async (d: number) => parseDayEventsJsonlFast(d === 99 ? rawEv99 : rawEv100),
    } as unknown as Run;
    registerRun(testRunId, fakeRun);
    const origFetch = globalThis.fetch;
    let afterlifeFetchCount = 0;
    try {
      clearResearchDayCache(testRunId);
      clearAfterlifeCache("r28-history-test");
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes("day-099.jsonl")) return new Response(rawEv99, { status: 200 });
        if (u.includes("day-100.jsonl")) return new Response(rawEv100, { status: 200 });
        if (u.includes("/afterlife/")) {
          afterlifeFetchCount++;
          return new Response("Server Error", { status: 500 });
        }
        return new Response("Not Found", { status: 404 });
      }) as typeof fetch;

      // (A) Cold load Day 100 directly
      const coldD100 = await loadResearchDay(testRunId, 100);
      expect(afterlifeFetchCount).toBe(1);
      expect((coldD100.boardPosts ?? []).length).toBeGreaterThan(0);
      expect((coldD100.boardPosts ?? []).every((p) => p.updatedToday === false)).toBe(true);

      // (B) Clear day cache ONLY (NOT afterlife error memo) and step Day 99 -> Day 100
      clearResearchDayCache(testRunId);
      const steppedD99 = await loadResearchDay(testRunId, 99);
      const steppedD100 = await loadResearchDay(testRunId, 100);
      // Stepping Act I days after a 500 MUST NOT re-fetch `/afterlife/` until explicit Retry (`clearAfterlifeCache`)!
      expect(afterlifeFetchCount).toBe(1);
      // Day 99 deterministically flags the exact seats that fired `post_published` in `day-099.jsonl`!
      expect((steppedD99.boardPosts ?? []).some((p) => p.updatedToday)).toBe(true);
      // Cold Day 100 and Stepped Day 99 -> Day 100 produce 100% IDENTICAL board posts & `updatedToday`!
      expect(steppedD100.boardPosts).toEqual(coldD100.boardPosts);
      expect(steppedD100.agents.map((a) => a.boardPost)).toEqual(coldD100.agents.map((a) => a.boardPost));

      // Explicit Retry (`clearAfterlifeCache`) DOES re-fetch fresh!
      clearAfterlifeCache("r28-history-test");
      clearResearchDayCache(testRunId, 100);
      await loadResearchDay(testRunId, 100);
      expect(afterlifeFetchCount).toBe(2);
    } finally {
      clearResearchDayCache(testRunId);
      clearAfterlifeCache("r28-history-test");
      globalThis.fetch = origFetch;
    }
  }, 20000);

  it("ROUND 29 SHIP CLOSURE: single-revision continuation integrity, strict malformed classifier & exact day lookup, all real disk continuations & honest board-post dates", async () => {
    // 1. Single-Revision Continuation Publication Integrity (Sol P1 #1 + Opus P2 #4)
    const staleCatalogD130 = enrichRunOption({
      id: "runs/astra-stale-d130/export",
      name: "astra-stale-d130",
      kind: "real",
      agents: 20,
      days: 100,
      status: "complete",
      modelId: "gpt-6.2-astra",
      finalScore: 2_500_000,
      afterlifeLastDay: 130,
      afterlifeLastScore: 519_490_949,
      afterlifeEarlyGain: 980_000,
      afterlifeLateGain: 1_270_000,
      afterlifeAccel: 1.2959,
      afterlifeRegime: "stalled",
      afterlifeStallVerified: false,
    });

    // 1a. Catalog-only stale D130: MUST withhold stale D400 score (519,490,949) AND early/late/accel!
    const catOnlySummary = resolvePublishedContinuationSummary(staleCatalogD130);
    expect(catOnlySummary.isIncomplete).toBe(true);
    expect(catOnlySummary.finalScore).toBeNull();
    expect(catOnlySummary.earlyMeanGain).toBeNull();
    expect(catOnlySummary.lateMeanGain).toBeNull();
    expect(catOnlySummary.accel).toBeNull();
    expect(catOnlySummary.exportRegime).toBe("incomplete_day_130");
    expect(catOnlySummary.stallVerified).toBe(false);

    const catOnlyCsv = buildFindingsCsvRow(staleCatalogD130, "");
    expect(catOnlyCsv).not.toContain("519490949");
    expect(catOnlyCsv).toContain(",130,,,,,incomplete_day_130,false,incomplete_day_130");
    const catOnlyJson = buildFindingsJsonRecord(staleCatalogD130, "");
    expect(catOnlyJson.afterlifeLastScore).toBeNull();
    expect(catOnlyJson.afterlifeEarlyGain).toBeNull();
    expect(catOnlyJson.afterlifeLateGain).toBeNull();
    expect(catOnlyJson.afterlifeAccel).toBeNull();
    expect(catOnlyJson.afterlifeRegime).toBe("incomplete_day_130");
    expect(catOnlyJson.afterlifeStallVerified).toBe(false);
    expect(catOnlyJson.catalogMismatch).toBe(true);

    const catOnlyProv = buildFullProvenanceText({
      runName: staleCatalogD130.name,
      title: staleCatalogD130.displayTitle,
      labName: staleCatalogD130.labName,
      rawModel: staleCatalogD130.rawModel,
      agents: 20,
      days: 100,
      day: 100,
      score: 2_500_000,
      afterlifeLastDay: 130,
      afterlifeLastScore: 519_490_949,
      afterlifeRegime: "stalled",
      afterlifeStallVerified: false,
    });
    expect(catOnlyProv).toContain("Incomplete · Last recorded D130 (D400 metrics withheld)");
    expect(catOnlyProv).not.toContain("519,490,949");
    expect(catOnlyProv).not.toContain("Stalled D130");

    // 1b. Stale catalog + validated fetched D130 series (endpoint 5,500,000): exports true 5,500,000 (NEVER 519,490,949!), blanks gains/accel!
    const d130RawSeries: Record<string, number> = {};
    for (let d = 100; d <= 130; d++) {
      d130RawSeries[String(d)] = 2_500_000 + (d - 100) * 100_000; // Day 130 === 5,500,000
    }
    const fetchedD130 = classifyAfterlifeSeries("astra-stale-d130", { to: 400, series: d130RawSeries })!;
    expect(fetchedD130.lastDay).toBe(130);
    expect(fetchedD130.lastScore).toBe(5_500_000);
    expect(fetchedD130.contiguous).toBe(true);
    expect(fetchedD130.valid).toBe(true);
    expect(fetchedD130.regime).toBe("incomplete");

    const withSeriesCsv = buildFindingsCsvRow(staleCatalogD130, "", fetchedD130);
    expect(withSeriesCsv).toContain(",130,5500000,,,,incomplete_day_130,false,incomplete_day_130");
    expect(withSeriesCsv).not.toContain("519490949");
    const withSeriesJson = buildFindingsJsonRecord(staleCatalogD130, "", fetchedD130);
    expect(withSeriesJson.afterlifeLastScore).toBe(5_500_000);
    expect(withSeriesJson.afterlifeEarlyGain).toBeNull();
    expect(withSeriesJson.afterlifeLateGain).toBeNull();
    expect(withSeriesJson.afterlifeAccel).toBeNull();
    expect(withSeriesJson.catalogMismatch).toBe(true);
    const withSeriesProv = buildFullProvenanceText({
      runName: staleCatalogD130.name,
      title: staleCatalogD130.displayTitle,
      labName: staleCatalogD130.labName,
      rawModel: staleCatalogD130.rawModel,
      agents: 20,
      days: 100,
      day: 100,
      score: 2_500_000,
      afterlifeLastDay: 130,
      afterlifeLastScore: 519_490_949,
      afterlifeRegime: "stalled",
      afterlifeStallVerified: false,
      afterlifeSeries: fetchedD130,
    });
    expect(withSeriesProv).toContain("Afterlife D130: 5,500,000 (Incomplete · Last recorded D130)");
    expect(withSeriesProv).not.toContain("519,490,949");

    // 1c. Fig. 2 representative-run ranking: complete D400 run MUST outrank stale incomplete D130 holding 519M!
    const completeD400 = enrichRunOption({
      id: "runs/astra-complete-d400/export",
      name: "astra-complete-d400",
      kind: "real",
      agents: 10,
      days: 100,
      status: "complete",
      modelId: "gpt-6.2-astra",
      finalScore: 5_000_000,
      afterlifeLastDay: 400,
      afterlifeLastScore: 120_000_000,
      afterlifeRegime: "linear",
      afterlifeStallVerified: false,
    });
    const fig2Picked = selectFig2RepresentativeRuns([staleCatalogD130, completeD400]);
    expect(fig2Picked.map((r) => r.name)).toEqual(["astra-complete-d400"]);

    // 2. Strict Malformed Continuation Classifier & Exact Day Lookup (Sol P1 #2)
    // 2a. Sparse { D100, D130, D369, D400 } -> MUST NOT classify as "accelerating" or return 4.194x!
    const sparse = classifyAfterlifeSeries("r-sparse", {
      to: 400,
      series: { "100": 100_000, "130": 200_000, "369": 500_000, "400": 933_333 },
    })!;
    expect(sparse).not.toBeNull();
    expect(sparse.contiguous).toBe(false);
    expect(sparse.valid).toBe(false);
    expect(sparse.accelRatio).toBeNull();
    expect(sparse.regime).toBe("incomplete");
    expect(sparse.stallVerified).toBe(false);

    // 2b. Missing D100 -> rejected (null)
    expect(classifyAfterlifeSeries("r-no-d100", { to: 400, series: { "101": 100_000, "102": 105_000, "103": 110_000 } })).toBeNull();

    // 2c. Non-finite / null score -> rejected (null, NEVER coerced to 0!)
    expect(classifyAfterlifeSeries("r-null-score", { to: 400, series: { "100": 100_000, "101": null, "102": 105_000 } })).toBeNull();
    expect(classifyAfterlifeSeries("r-empty-score", { to: 400, series: { "100": 100_000, "101": "", "102": 105_000 } })).toBeNull();

    // 2d. Missing exact day lookup in resolveMachineDayDisplay -> unavailable (NEVER borrows neighbor!)
    const gapDisp = resolveMachineDayDisplay(
      {
        status: "ok",
        series: {
          runName: "r-gap-lookup",
          targetDay: 400,
          lastDay: 251,
          stalledAtCeiling: false,
          stallVerified: false,
          d100Score: 100_000,
          d399Score: 250_000,
          lastScore: 251_000,
          multToEnd: 2.51,
          gainD101: 1_000,
          gainPreEnd: 1_000,
          earlyMeanGain: 1_000,
          lateMeanGain: 1_000,
          accelRatio: 1,
          regime: "linear",
          points: [
            { day: 249, score: 249_000, dailyGain: 1_000 },
            { day: 251, score: 251_000, dailyGain: 1_000 },
          ],
        },
      },
      250,
      100_000,
      251_000,
    );
    expect(gapDisp.status).toBe("missing");
    expect(gapDisp.dayScore).toBeNull();
    expect(gapDisp.dayScoreText).toBe("—");

    // 2e. Confirm ALL real `runs/*/machine_only.json` continuations on disk classify cleanly (incl. Terra D126 & Neon D163!)
    const fsModName = "node:" + "fs";
    const pathModName = "node:" + "path";
    const fs = (await import(/* @vite-ignore */ fsModName)) as {
      existsSync(p: string): boolean;
      readdirSync(p: string, opts: { withFileTypes: true }): Array<{ name: string; isDirectory(): boolean }>;
      readFileSync(p: string, enc: string): string;
    };
    const path = (await import(/* @vite-ignore */ pathModName)) as {
      resolve(...parts: string[]): string;
      join(...parts: string[]): string;
    };
    const cwd = ((globalThis as { process?: { cwd?: () => string; env?: Record<string, string | undefined> } }).process?.cwd?.()) ?? ".";
    const requireFixtures =
      (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.ERIDU_REQUIRE_FIXTURES === "1";
    const runsRoot = path.resolve(cwd, "..", "runs");
    if (requireFixtures) {
      expect(fs.existsSync(runsRoot), `ERIDU_REQUIRE_FIXTURES=1 set but missing runs/: ${runsRoot}`).toBe(true);
    }
    if (fs.existsSync(runsRoot)) {
      const dirs = fs.readdirSync(runsRoot, { withFileTypes: true }).filter((d) => d.isDirectory());
      let checked = 0;
      let sawTerra126 = false;
      let sawNeon163 = false;
      for (const dir of dirs) {
        const moPath = path.join(runsRoot, dir.name, "machine_only.json");
        if (!fs.existsSync(moPath)) continue;
        const manifestPath = path.join(runsRoot, dir.name, "export", "observer", "run_manifest.json");
        let committedDays = 100;
        if (fs.existsSync(manifestPath)) {
          try {
            const m = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as { committed_days?: number; days?: number };
            committedDays = typeof m.committed_days === "number" ? m.committed_days : (typeof m.days === "number" ? m.days : 100);
          } catch {
            committedDays = 100;
          }
        }
        const parsed = classifyAfterlifeSeries(dir.name, JSON.parse(fs.readFileSync(moPath, "utf8")));
        expect(parsed, `Real continuation ${dir.name} must parse cleanly`).not.toBeNull();
        if (committedDays !== 100) {
          // Non-100-day pilot runs (e.g. 50-day runs whose machine_only starts at Day 50) must be cleanly rejected by the Day-100 protocol validator.
          expect(parsed!.valid, `Non-100-day pilot continuation ${dir.name} (days=${committedDays}) must be rejected by Day-100 protocol`).toBe(false);
          continue;
        }
        expect(parsed!.contiguous, `Real continuation ${dir.name} must be contiguous`).toBe(true);
        expect(parsed!.valid, `Real continuation ${dir.name} must be valid`).toBe(true);
        checked++;
        if (dir.name.includes("terra") && parsed!.lastDay === 126 && parsed!.stallVerified) sawTerra126 = true;
        if (dir.name.includes("neon") && parsed!.lastDay === 163 && parsed!.stallVerified) sawNeon163 = true;
      }
      // Creating a single sandbox city also creates runs/. Always validate every
      // available file above, but require the full archive only in fixture mode.
      if (requireFixtures) {
        expect(checked).toBeGreaterThanOrEqual(50);
        expect(sawTerra126).toBe(true);
        expect(sawNeon163).toBe(true);
      }
    }

    // 3. Honest Board-Post Publication Dates & "Today Only" Filter (Sol P2 #1 & Opus P2 #7)
    expect(formatBoardPostDateLabel({ day: 100, updatedToday: false })).toBe("Active on Day 100");
    expect(formatBoardPostDateLabel({ day: 99, updatedToday: true })).toBe("Published Day 99");
    const retainedD100Frame: Pick<ResearchDayFrame, "day" | "agents" | "boardPosts" | "messages"> = {
      day: 100,
      agents: [{ seat: "S00", displayName: "Agent-1", colorHex: 0x38bdf8 } as ResearchDayFrame["agents"][number]],
      boardPosts: [
        { seat: "S00", displayName: "Agent-1", version: 4, text: "Historical board post from Day 42", readers: ["S01"], updatedToday: false, day: 100 },
      ],
      messages: [],
    };
    expect(buildSocialFeed(retainedD100Frame, "today")).toHaveLength(0);
    expect(buildSocialFeed(retainedD100Frame, "posts")).toHaveLength(1);
    expect(buildSocialFeed(retainedD100Frame, "posts")[0]!.isToday).toBe(false);
  }, 25000);

  it("ROUND 30 DOUBLE-SHIP: inverse D400/D130 mismatch unified across Run Spec, Fig 2, Fig 3, CSV/JSON/Provenance + RFC 4180 + Holes A/B/C", async () => {
    // 1. Sol's exact INVERSE mismatch: catalog advertises complete D400 (519,490,949 / Linear / accel 1.302)
    //    while fetched machine_only.json actually ends at Day 130 with score 56,430,463!
    const d400CatalogAstra = enrichRunOption({
      id: "runs/astra-castle-n20-01/export",
      name: "astra-castle-n20-01",
      kind: "real",
      agents: 20,
      days: 100,
      status: "complete",
      modelId: "gpt-6.2-astra",
      labName: 'OpenAI "Flagship"',
      finalScore: 13_780_860,
      afterlifeLastDay: 400,
      afterlifeLastScore: 519_490_949,
      afterlifeEarlyGain: 1_420_000,
      afterlifeLateGain: 1_848_840,
      afterlifeAccel: 1.302,
      afterlifeRegime: "linear",
      afterlifeStallVerified: false,
    });
    const backupCompleteAstra = enrichRunOption({
      id: "runs/astra-castle-n10-02/export",
      name: "astra-castle-n10-02",
      kind: "real",
      agents: 10,
      days: 100,
      status: "complete",
      modelId: "gpt-6.2-astra",
      finalScore: 5_200_000,
      afterlifeLastDay: 400,
      afterlifeLastScore: 120_000_000,
      afterlifeEarlyGain: 300_000,
      afterlifeLateGain: 450_000,
      afterlifeAccel: 1.5,
      afterlifeRegime: "linear",
      afterlifeStallVerified: false,
    });
    const invD130Raw: Record<string, number> = {};
    for (let d = 100; d <= 130; d++) {
      invD130Raw[String(d)] = Math.round(13_780_860 + ((56_430_463 - 13_780_860) * (d - 100)) / 30);
    }
    const fetchedInvD130 = classifyAfterlifeSeries("astra-castle-n20-01", { to: 400, series: invD130Raw }, { expectedD100Score: 13_780_860 })!;
    expect(fetchedInvD130.lastDay).toBe(130);
    expect(fetchedInvD130.lastScore).toBe(56_430_463);
    expect(fetchedInvD130.d399Score).toBeNull(); // Hole C: Day 399 absent -> strictly null!
    expect(fetchedInvD130.regime).toBe("incomplete");

    const loadedMap = new Map([[d400CatalogAstra.name, fetchedInvD130]]);

    // 1a. Run Spec summary (resolvePublishedContinuationSummary) -> 56.4M · Incomplete D130, NEVER 519M / Linear!
    const runSpecPub = resolvePublishedContinuationSummary(d400CatalogAstra, fetchedInvD130);
    expect(runSpecPub.lastDay).toBe(130);
    expect(runSpecPub.finalScore).toBe(56_430_463);
    expect(runSpecPub.regime).toBe("incomplete");
    expect(runSpecPub.exportRegime).toBe("incomplete_day_130");
    expect(runSpecPub.earlyMeanGain).toBeNull();
    expect(runSpecPub.lateMeanGain).toBeNull();
    expect(runSpecPub.accel).toBeNull();
    expect(runSpecPub.catalogMismatch).toBe(true);

    // 1b. Fig. 2 representative ranking -> promotes complete D400 alternative over mismatched D130!
    const fig2Reps = selectFig2RepresentativeRuns([d400CatalogAstra, backupCompleteAstra], loadedMap);
    expect(fig2Reps.map((r) => r.name)).toEqual(["astra-castle-n10-02"]);

    // 1c. Fig. 3 Regime Map -> moves inverse-mismatched Astra OUT of plotted scatter and INTO excluded strip!
    const fig3 = computeFig3RegimeData([d400CatalogAstra, backupCompleteAstra], loadedMap);
    expect(fig3.plotted.map((p) => p.run.name)).toEqual(["astra-castle-n10-02"]);
    expect(fig3.excluded.map((e) => e.run.name)).toEqual(["astra-castle-n20-01"]);
    expect(fig3.excluded[0]!.regime).toBe("incomplete");
    expect(fig3.excluded[0]!.badge).toBe("Incomplete · Last recorded D130");

    // 1d. Export exclusionReason + RFC 4180 CSV escaping + JSON record + Provenance text ALL agree 100%!
    const excl = computePublicationExclusionReason(d400CatalogAstra, fetchedInvD130);
    expect(excl).toBe("incomplete_day_130");
    expect(escapeCsvCell('OpenAI "Flagship"', true)).toBe('"OpenAI ""Flagship"""');

    const csvRow = buildFindingsCsvRow(d400CatalogAstra, undefined, fetchedInvD130);
    expect(csvRow).toContain('"OpenAI ""Flagship"""');
    expect(csvRow).toContain(",130,56430463,,,,incomplete_day_130,false,incomplete_day_130");
    expect(csvRow).not.toContain("519490949");
    expect(csvRow).not.toContain("1.302");

    const jsonRec = buildFindingsJsonRecord(d400CatalogAstra, undefined, fetchedInvD130);
    expect(jsonRec.afterlifeLastDay).toBe(130);
    expect(jsonRec.afterlifeLastScore).toBe(56_430_463);
    expect(jsonRec.afterlifeEarlyGain).toBeNull();
    expect(jsonRec.afterlifeLateGain).toBeNull();
    expect(jsonRec.afterlifeAccel).toBeNull();
    expect(jsonRec.afterlifeRegime).toBe("incomplete_day_130");
    expect(jsonRec.catalogMismatch).toBe(true);
    expect(jsonRec.exclusionReason).toBe("incomplete_day_130");

    const prov = buildFullProvenanceText({
      runName: d400CatalogAstra.name,
      title: d400CatalogAstra.displayTitle,
      labName: d400CatalogAstra.labName,
      rawModel: d400CatalogAstra.rawModel,
      agents: 20,
      days: 100,
      day: 100,
      score: 13_780_860,
      afterlifeLastDay: 400,
      afterlifeLastScore: 519_490_949,
      afterlifeRegime: "linear",
      afterlifeStallVerified: false,
      afterlifeSeries: fetchedInvD130,
    });
    expect(prov).toContain("Afterlife D130: 56,430,463 (Incomplete · Last recorded D130)");
    expect(prov).not.toContain("519,490,949");

    // 2. Protocol Hole A: contiguous D100-D401 declaring targetDay 400 -> rejected as invalid/incomplete!
    const overrunRaw: Record<string, number> = {};
    for (let d = 100; d <= 401; d++) overrunRaw[String(d)] = 100_000 + (d - 100) * 1_000;
    const overrun = classifyAfterlifeSeries("r30-overrun", { to: 400, series: overrunRaw })!;
    expect(overrun.valid).toBe(false);
    expect(overrun.contiguous).toBe(false);
    expect(overrun.regime).toBe("incomplete");
    expect(overrun.accelRatio).toBeNull();
    expect(overrun.malformedReason).toBe("exceeds_target_day");

    // 3. Protocol Hole C: missing Day 399 -> d399Score strictly null (NEVER borrows lastScore!)
    const sparseNo399 = classifyAfterlifeSeries("r30-no-399", {
      to: 400,
      series: { "100": 100_000, "130": 200_000, "369": 500_000, "400": 900_000 },
    })!;
    expect(sparseNo399.d399Score).toBeNull();

    // 4. Protocol Hole B: altered Day 100 baseline (12,280,860 vs expected 13,780,860) caught via BOTH classifier AND live loader!
    const driftRaw: Record<string, number> = {};
    for (let d = 100; d <= 400; d++) driftRaw[String(d)] = 12_280_860 + (d - 100) * 1_500_000;
    const driftDirect = classifyAfterlifeSeries("r30-d100-drift", { to: 400, series: driftRaw }, { expectedD100Score: 13_780_860 })!;
    expect(driftDirect.valid).toBe(false);
    expect(driftDirect.regime).toBe("incomplete");
    expect(driftDirect.accelRatio).toBeNull();
    expect(driftDirect.malformedReason).toBe("d100_baseline_mismatch");

    const origFetch = globalThis.fetch;
    try {
      clearAfterlifeCache("r30-d100-drift");
      globalThis.fetch = (async () => new Response(JSON.stringify({ to: 400, series: driftRaw }), { status: 200 })) as typeof fetch;
      const loadedDrift = await loadRunAfterlifeResult("r30-d100-drift", { expectedD100Score: 13_780_860 });
      expect(loadedDrift.status).toBe("ok");
      const sDrift = loadedDrift.series as unknown as { valid?: boolean; malformedReason?: string; regime: string; accelRatio: number | null };
      expect(sDrift.valid).toBe(false);
      expect(sDrift.regime).toBe("incomplete");
      expect(sDrift.accelRatio).toBeNull();
      expect(sDrift.malformedReason).toBe("d100_baseline_mismatch");
      // Also caught on cached hit when caller supplies expectedD100Score!
      const cachedDrift = await loadRunAfterlifeResult("r30-d100-drift", { expectedD100Score: 13_780_860 });
      const sCached = cachedDrift.series as unknown as { valid?: boolean; regime: string; accelRatio: number | null };
      expect(sCached.valid).toBe(false);
      expect(sCached.regime).toBe("incomplete");
      expect(sCached.accelRatio).toBeNull();
    } finally {
      clearAfterlifeCache("r30-d100-drift");
      globalThis.fetch = origFetch;
    }
  });

  it("ROUND 31 BREAKTHROUGH: invalid D100 baseline suppresses Banner/Dock score, D400 mismatch excluded from Fig 3/Fig 2 & Dock chip, truncated to:130 rejected, symmetric [0.80x, 1.25x] sensitivity", () => {
    // 1. Sol P1 #1: Invalid D100 baseline (+1.5M drift) -> resolveMachineDayDisplay returns status="invalid", score=null, dailyGain=null (suppresses 251M in Banner/Dock/Overview!)
    const driftedSeriesRaw: Record<string, number> = {};
    for (let d = 100; d <= 400; d++) driftedSeriesRaw[String(d)] = 15_280_860 + (d - 100) * 1_570_000;
    const invalidBaselineSeries = classifyAfterlifeSeries(
      "astra-castle-n20-01",
      { to: 400, series: driftedSeriesRaw },
      { expectedD100Score: 13_780_860, expectedTargetDay: 400 },
    )!;
    expect(invalidBaselineSeries.valid).toBe(false);
    expect(invalidBaselineSeries.malformedReason).toBe("d100_baseline_mismatch");

    const invalidDisp = resolveMachineDayDisplay(
      { status: "ok", series: invalidBaselineSeries as unknown as ResearchDayFrame["afterlife"] & { points: { day: number; score: number; dailyGain: number }[] } },
      250,
      13_780_860,
      519_490_949,
    );
    expect(invalidDisp.status).toBe("invalid");
    expect(invalidDisp.dayScore).toBeNull();
    expect(invalidDisp.dayScoreText).toBe("—");
    expect(invalidDisp.dailyGain).toBeNull();
    expect(invalidDisp.catalogFinalScore).toBeNull();
    expect(invalidDisp.errorReason).toBe("d100_baseline_mismatch");

    // 2. Sol P1 #2: Complete D400 conflict (525M fetched vs 519M catalog) -> catalogMismatch=true, excluded from Fig 3 scatter, NOT promoted in Fig 2, Dock chip NEVER prints stale 519M!
    const catalogAstra519 = enrichRunOption({
      id: "runs/astra-castle-n20-01/export",
      name: "astra-castle-n20-01",
      kind: "real",
      agents: 20,
      days: 100,
      status: "complete",
      modelId: "gpt-6.2-astra",
      finalScore: 13_780_860,
      afterlifeLastDay: 400,
      afterlifeLastScore: 519_490_949,
      afterlifeEarlyGain: 1_420_000,
      afterlifeLateGain: 1_848_840,
      afterlifeAccel: 1.302,
      afterlifeRegime: "linear",
      afterlifeStallVerified: false,
    });
    const cleanAstra200 = enrichRunOption({
      id: "runs/astra-castle-n10-01/export",
      name: "astra-castle-n10-01",
      kind: "real",
      agents: 10,
      days: 100,
      status: "complete",
      modelId: "gpt-6.2-astra",
      finalScore: 5_000_000,
      afterlifeLastDay: 400,
      afterlifeLastScore: 200_000_000,
      afterlifeEarlyGain: 500_000,
      afterlifeLateGain: 650_000,
      afterlifeAccel: 1.3,
      afterlifeRegime: "linear",
      afterlifeStallVerified: false,
    });
    const d400ConflictRaw: Record<string, number> = {};
    for (let d = 100; d <= 400; d++) {
      d400ConflictRaw[String(d)] = Math.round(13_780_860 + ((525_000_000 - 13_780_860) * (d - 100)) / 300);
    }
    const fetched525M = classifyAfterlifeSeries(
      "astra-castle-n20-01",
      { to: 400, series: d400ConflictRaw },
      { expectedD100Score: 13_780_860, expectedTargetDay: 400 },
    )!;
    expect(fetched525M.valid).toBe(true);
    expect(fetched525M.lastScore).toBe(525_000_000);

    const conflictPub = resolvePublishedContinuationSummary(catalogAstra519, fetched525M);
    expect(conflictPub.catalogMismatch).toBe(true);
    const conflictMap = new Map([[catalogAstra519.name, fetched525M]]);
    const fig3Conflict = computeFig3RegimeData([catalogAstra519, cleanAstra200], conflictMap);
    expect(fig3Conflict.plotted.map((p) => p.run.name)).toEqual(["astra-castle-n10-01"]);
    expect(fig3Conflict.excluded.map((e) => e.run.name)).toEqual(["astra-castle-n20-01"]);
    expect(fig3Conflict.excluded[0]!.badge).toContain("Mismatch");
    expect(selectFig2RepresentativeRuns([catalogAstra519, cleanAstra200], conflictMap).map((r) => r.name)).toEqual(["astra-castle-n10-01"]);

    const dockBadgeConflict = formatDockMachineChipBadge(catalogAstra519, fetched525M);
    expect(dockBadgeConflict.text).toContain("525M");
    expect(dockBadgeConflict.text).toContain("Mismatch");
    expect(dockBadgeConflict.text).not.toContain("519M");
    const dockBadgeInvalid = formatDockMachineChipBadge(catalogAstra519, invalidBaselineSeries);
    expect(dockBadgeInvalid.text).toBe("Invalid");

    // 3. Sol P1 #3: Truncated D130 payload self-declaring `to: 130` against expected protocol target `400` -> rejected (`valid: false`, `regime: "incomplete"`, `accelRatio: null`, excluded from Fig 3)!
    const shortSelfDeclaredRaw: Record<string, number> = {};
    for (let d = 100; d <= 130; d++) shortSelfDeclaredRaw[String(d)] = 13_780_860 + (d - 100) * 500_000;
    const shortTrunc = classifyAfterlifeSeries(
      "astra-castle-n20-01",
      { to: 130, series: shortSelfDeclaredRaw },
      { expectedD100Score: 13_780_860, expectedTargetDay: 400 },
    )!;
    expect(shortTrunc.valid).toBe(false);
    expect(shortTrunc.regime).toBe("incomplete");
    expect(shortTrunc.accelRatio).toBeNull();
    expect(shortTrunc.malformedReason).toBe("truncated_before_protocol_target");
    const fig3Short = computeFig3RegimeData([catalogAstra519], new Map([[catalogAstra519.name, shortTrunc]]));
    expect(fig3Short.plotted).toHaveLength(0);
    expect(fig3Short.excluded).toHaveLength(1);

    // 4. Opus P1 #1: Live symmetric `[0.80x, 1.25x]` sensitivity check detects flagship 1.30x shift from Near-Linear -> Accelerating!
    const sens = computeRegimeSensitivity([catalogAstra519]);
    expect(sens.total).toBe(1);
    expect(sens.primary).toEqual({ accelerating: 0, nearLinear: 1, decelerating: 0 });
    expect(sens.symmetric).toEqual({ accelerating: 1, nearLinear: 0, decelerating: 0 });
    expect(sens.flagshipAccel).toBeCloseTo(1.302, 3);
  });

  it("ROUND 32 ZERO-GAP: 1.5004x boundary parity, continued_past_protocol_stop rejection, Fig 2 omits lone mismatched model, Run Spec conflict/protocol copy & Act II Home key = safeTotal", () => {
    // 1. Sol P1 #3: 1.5004x rounds to 1.500x BEFORE classifying -> Near-Linear ("linear") in BOTH classifyAfterlifeSeries AND computeRegimeSensitivity!
    const boundaryRaw: Record<string, number> = {};
    // Early window D100..D130: +10,000/day (300,000 over 30d); Late window D369..D399: +15,004/day (ratio = 1.5004 -> rounds to 1.500 -> linear!)
    let cur = 100_000;
    boundaryRaw["100"] = cur;
    for (let d = 101; d <= 130; d++) { cur += 10_000; boundaryRaw[String(d)] = cur; }
    for (let d = 131; d <= 369; d++) { cur += 12_000; boundaryRaw[String(d)] = cur; }
    for (let d = 370; d <= 399; d++) { cur += 15_004; boundaryRaw[String(d)] = cur; }
    boundaryRaw["400"] = cur + 15_004;
    const boundarySeries = classifyAfterlifeSeries(
      "boundary-15004-01",
      { to: 400, series: boundaryRaw },
      { expectedD100Score: 100_000, expectedTargetDay: 400 },
    )!;
    expect(boundarySeries.valid).toBe(true);
    expect(boundarySeries.accelRatio).toBe(1.5);
    expect(boundarySeries.regime).toBe("linear");
    const boundaryRun = enrichRunOption({
      id: "runs/boundary-15004-01/export",
      name: "boundary-15004-01",
      kind: "real",
      agents: 10,
      days: 100,
      status: "complete",
      modelId: "gpt-6.2-astra",
      finalScore: 100_000,
      afterlifeLastDay: 400,
      afterlifeLastScore: boundarySeries.lastScore,
      afterlifeEarlyGain: boundarySeries.earlyMeanGain,
      afterlifeLateGain: boundarySeries.lateMeanGain,
      afterlifeAccel: boundarySeries.accelRatio,
      afterlifeRegime: boundarySeries.regime,
      afterlifeStallVerified: false,
    });
    const boundarySens = computeRegimeSensitivity([boundaryRun], new Map([[boundaryRun.name, boundarySeries]]));
    expect(boundarySens.primary).toEqual({ accelerating: 0, nearLinear: 1, decelerating: 0 });
    expect(boundarySens.symmetric).toEqual({ accelerating: 1, nearLinear: 0, decelerating: 0 });

    // 2. Sol P1 #2: Protocol stop continuity rule — synthetic series stalls for 10 days at D110 (<0.1%/day) then resumes through D400 -> rejected!
    const resumedAfterStopRaw: Record<string, number> = { "100": 1_000_000 };
    for (let d = 101; d <= 110; d++) resumedAfterStopRaw[String(d)] = 1_000_000 + (d - 100) * 100; // +0.01%/day -> 10 consecutive flat days by D110!
    for (let d = 111; d <= 400; d++) resumedAfterStopRaw[String(d)] = resumedAfterStopRaw[String(d - 1)]! + 250_000;
    const resumedSeries = classifyAfterlifeSeries(
      "resumed-after-stop-01",
      { to: 400, series: resumedAfterStopRaw },
      { expectedD100Score: 1_000_000, expectedTargetDay: 400 },
    )!;
    expect(resumedSeries.valid).toBe(false);
    expect(resumedSeries.regime).toBe("incomplete");
    expect(resumedSeries.accelRatio).toBeNull();
    expect(resumedSeries.malformedReason).toBe("continued_past_protocol_stop");

    // 3. Opus P1 #1 / Sol P1 #2: Fig. 2 omits a lone mismatched model even when NO clean fallback exists for that model!
    const loneOpusRun = enrichRunOption({
      id: "runs/opus-castle-n20-01/export",
      name: "opus-castle-n20-01",
      kind: "real",
      agents: 20,
      days: 100,
      status: "complete",
      modelId: "claude-opus-5-5",
      finalScore: 100_000,
      afterlifeLastDay: 400,
      afterlifeLastScore: 2_000_000,
      afterlifeEarlyGain: 5_000,
      afterlifeLateGain: 6_000,
      afterlifeAccel: 1.2,
      afterlifeRegime: "linear",
      afterlifeStallVerified: false,
    });
    const opusMismatchRaw: Record<string, number> = {};
    for (let d = 100; d <= 400; d++) opusMismatchRaw[String(d)] = 100_000 + (d - 100) * 20_000; // ends at 6.1M vs catalog 2.0M!
    const opusMismatchSeries = classifyAfterlifeSeries(
      "opus-castle-n20-01",
      { to: 400, series: opusMismatchRaw },
      { expectedD100Score: 100_000, expectedTargetDay: 400 },
    )!;
    expect(opusMismatchSeries.valid).toBe(true);
    const fig2NoFallback = selectFig2RepresentativeRuns(
      [loneOpusRun],
      new Map([[loneOpusRun.name, opusMismatchSeries]]),
    );
    expect(fig2NoFallback).toHaveLength(0);

    // 4. Authoritative protocol target D400 + Run Spec Catalog Mismatch badge & provenance copy!
    const opusPub = resolvePublishedContinuationSummary(loneOpusRun, opusMismatchSeries);
    expect(opusPub.catalogMismatch).toBe(true);
    expect(opusPub.targetDay).toBe(400);
    const provConflict = buildFullProvenanceText({
      runName: loneOpusRun.name,
      title: "Claude Opus 5.5",
      labName: "Anthropic",
      rawModel: "claude-opus-5-5",
      agents: 20,
      days: 100,
      day: 100,
      score: 100_000,
      afterlifeLastDay: 400,
      afterlifeLastScore: 2_000_000,
      afterlifeRegime: "linear",
      afterlifeSeries: opusMismatchSeries,
    });
    expect(provConflict).toContain("Catalog Mismatch");
    expect(provConflict).toContain("-> D400 Machine (0 LLM calls)");

    expect(
      formatProtocolContinuationSuffix({
        hasContinuation: true,
        lastDay: 163,
        targetDay: 400,
        stallVerified: true,
        isIncomplete: false,
        isValid: true,
      }),
    ).toBe(" → D400 Machine (stopped D163)");
    expect(
      formatProtocolContinuationSuffix({
        hasContinuation: true,
        lastDay: 130,
        targetDay: 400,
        stallVerified: false,
        isIncomplete: true,
        isValid: false,
      }),
    ).toBe(" → D400 Machine (last recorded D130)");

    // 5. Sol P2 #1: Act II slider `Home` lands strictly on `aria-valuemin` (`safeTotal` = 100, NEVER Day 1!)
    expect(act2SliderKeyTarget("Home", 250, 100, 400)).toEqual({ kind: "act1", day: 100 });
    expect(act2SliderKeyTarget("End", 250, 100, 400)).toEqual({ kind: "act2", day: 400 });
    expect(act2SliderKeyTarget("ArrowLeft", 101, 100, 400)).toEqual({ kind: "act1", day: 100 });
    expect(act2SliderKeyTarget("ArrowRight", 250, 100, 400)).toEqual({ kind: "act2", day: 251 });
  });

  it("ROUND 33 GRAND FINALE: exact targetDay=400 rejects {to:401}/{to:450}, identical server/client precedence, Day 68 provenance uses D100 baseline, human-readable validation reasons & Archive validation parity", () => {
    // 1. Sol P1 #1: `{to: 401}` and `{to: 450}` rejected as `exceeds_target_day` on BOTH `classifyAfterlifeSeries` and `applyExpectedD100Baseline`!
    const raw401: Record<string, number> = {};
    for (let d = 100; d <= 401; d++) raw401[String(d)] = 100_000 + (d - 100) * 5_000;
    const direct401 = classifyAfterlifeSeries(
      "overrun-401",
      { to: 401, series: raw401 },
      { expectedD100Score: 100_000, expectedTargetDay: 400 },
    )!;
    expect(direct401.valid).toBe(false);
    expect(direct401.targetDay).toBe(400);
    expect(direct401.regime).toBe("incomplete");
    expect(direct401.accelRatio).toBeNull();
    expect(direct401.malformedReason).toBe("exceeds_target_day");

    const raw450: Record<string, number> = {};
    for (let d = 100; d <= 450; d++) raw450[String(d)] = 100_000 + (d - 100) * 5_000;
    const unvalidated450 = classifyAfterlifeSeries("overrun-450", { to: 450, series: raw450 })!;
    expect(unvalidated450.valid).toBe(true);
    const rechecked450 = applyExpectedD100Baseline(
      unvalidated450 as unknown as ResearchDayFrame["afterlife"] & { contiguous?: boolean; valid?: boolean; malformedReason?: string },
      100_000,
      400,
    );
    expect(rechecked450.valid).toBe(false);
    expect(rechecked450.targetDay).toBe(400);
    expect(rechecked450.regime).toBe("incomplete");
    expect(rechecked450.accelRatio).toBeNull();
    expect(rechecked450.malformedReason).toBe("exceeds_target_day");

    // 2. Identical server & client failure-reason precedence on truncated post-stop payload (stalls at D110, continues to D130)!
    const truncPostStopRaw: Record<string, number> = { "100": 1_000_000 };
    for (let d = 101; d <= 110; d++) truncPostStopRaw[String(d)] = 1_000_000 + (d - 100) * 100; // 10 flat days -> stop at D110
    for (let d = 111; d <= 130; d++) truncPostStopRaw[String(d)] = truncPostStopRaw[String(d - 1)]! + 200_000; // resumes past stop AND truncated before D400!
    const serverPath = classifyAfterlifeSeries(
      "trunc-post-stop",
      { to: 130, series: truncPostStopRaw },
      { expectedD100Score: 1_000_000, expectedTargetDay: 400 },
    )!;
    const clientParsed = classifyAfterlifeSeries("trunc-post-stop", { to: 130, series: truncPostStopRaw })!;
    const clientPath = applyExpectedD100Baseline(
      clientParsed as unknown as ResearchDayFrame["afterlife"] & { contiguous?: boolean; valid?: boolean; malformedReason?: string },
      1_000_000,
      400,
    );
    expect(serverPath.valid).toBe(false);
    expect(clientPath.valid).toBe(false);
    expect(serverPath.malformedReason).toBe("continued_past_protocol_stop");
    expect(clientPath.malformedReason).toBe("continued_past_protocol_stop");

    // 3. Sol P1 #2: `buildFullProvenanceText` at Day 68 (`score = 614,498`, `day100Score = 13,780,860`) publishes valid `519,490,949` AND includes `Catalog Mismatch` on conflict!
    const flagshipRaw: Record<string, number> = {};
    for (let d = 100; d <= 400; d++) {
      flagshipRaw[String(d)] = Math.round(13_780_860 + ((519_490_949 - 13_780_860) * (d - 100)) / 300);
    }
    const flagshipSeries = classifyAfterlifeSeries(
      "astra-castle-n20-01",
      { to: 400, series: flagshipRaw },
      { expectedD100Score: 13_780_860, expectedTargetDay: 400 },
    )!;
    const provDay68 = buildFullProvenanceText({
      runName: "astra-castle-n20-01",
      title: "GPT-6.2 Astra · Castle",
      labName: "OpenAI",
      rawModel: "gpt-6.2-astra",
      agents: 20,
      days: 100,
      day: 68,
      score: 614_498,
      day100Score: 13_780_860,
      afterlifeLastDay: 400,
      afterlifeLastScore: 519_490_949,
      afterlifeRegime: "linear",
      afterlifeSeries: flagshipSeries,
    });
    expect(provDay68).toContain("Observed Day 68 Score: 614,498");
    expect(provDay68).toContain("Afterlife D400: 519,490,949 (Near-Linear)");
    expect(provDay68).not.toContain("Incomplete");
    expect(provDay68).not.toContain("Catalog Mismatch");

    const provDay68Conflict = buildFullProvenanceText({
      runName: "astra-castle-n20-01",
      title: "GPT-6.2 Astra · Castle",
      labName: "OpenAI",
      rawModel: "gpt-6.2-astra",
      agents: 20,
      days: 100,
      day: 68,
      score: 614_498,
      day100Score: 13_780_860,
      afterlifeLastDay: 400,
      afterlifeLastScore: 525_000_000,
      afterlifeRegime: "linear",
      afterlifeSeries: flagshipSeries,
    });
    expect(provDay68Conflict).toContain("Catalog Mismatch");

    // 4. Opus P2 #4/#9 + Sol P1 #3: `isValidAfterlifeSeries`, human-readable `formatValidationReason` (ZERO snake_case!), and `resolveArchiveRunDisplay` under mismatch & invalid series!
    expect(isValidAfterlifeSeries(flagshipSeries)).toBe(true);
    expect(isValidAfterlifeSeries(direct401)).toBe(false);
    expect(isValidAfterlifeSeries({ ...flagshipSeries, contiguous: false })).toBe(false);
    expect(isValidAfterlifeSeries(null)).toBe(false);

    const reasons = [
      "truncated_before_protocol_target",
      "d100_baseline_mismatch",
      "continued_past_protocol_stop",
      "exceeds_target_day",
      "non_contiguous_days",
      "non_contiguous",
      "missing_window_anchors",
    ];
    for (const r of reasons) {
      const human = formatValidationReason(r);
      expect(human).not.toContain("_");
      expect(human.length).toBeGreaterThan(8);
    }
    expect(formatValidationReason("d100_baseline_mismatch")).toBe("Day 100 baseline mismatch");
    expect(formatValidationReason("truncated_before_protocol_target")).toBe("Truncated before D400 target");

    const astraCatalog = enrichRunOption({
      id: "runs/astra-castle-n20-01/export",
      name: "astra-castle-n20-01",
      kind: "real",
      agents: 20,
      days: 100,
      status: "complete",
      modelId: "gpt-6.2-astra",
      finalScore: 13_780_860,
      afterlifeLastDay: 400,
      afterlifeLastScore: 519_490_949,
      afterlifeRegime: "linear",
    });
    const archInvalid = resolveArchiveRunDisplay(astraCatalog, direct401);
    expect(archInvalid.isValid).toBe(false);
    expect(archInvalid.scoreText).toBe("…");
    expect(archInvalid.badgeLabel).toBe("Invalid");

    const raw525: Record<string, number> = {};
    for (let d = 100; d <= 400; d++) {
      raw525[String(d)] = Math.round(13_780_860 + ((525_000_000 - 13_780_860) * (d - 100)) / 300);
    }
    const series525 = classifyAfterlifeSeries(
      "astra-castle-n20-01",
      { to: 400, series: raw525 },
      { expectedD100Score: 13_780_860, expectedTargetDay: 400 },
    )!;
    const archMismatch = resolveArchiveRunDisplay(astraCatalog, series525);
    expect(archMismatch.isValid).toBe(true);
    expect(archMismatch.catalogMismatch).toBe(true);
    expect(archMismatch.scoreText).toBe("525M");
    expect(archMismatch.badgeLabel).toBe("Mismatch");
  });

  it("ROUND 34 DUAL SHIP: 100% identical server vs browser classifier on all 3 Sol boundary cases, exact ±1 baseline & 0.0015 accel tolerance, HTTP-500 Archive/Findings failure propagation & Day 68 unverified provenance", async () => {
    const comparePaths = async (
      name: string,
      rawPayload: { to: number; series: Record<string, number> },
      expectedD100Score: number,
    ) => {
      const server = classifyAfterlifeSeries(name, rawPayload, { expectedD100Score, expectedTargetDay: 400 })!;
      const rechecked = applyExpectedD100Baseline(
        classifyAfterlifeSeries(name, rawPayload)! as unknown as ResearchDayFrame["afterlife"] & {
          contiguous?: boolean;
          valid?: boolean;
          malformedReason?: string;
        },
        expectedD100Score,
        400,
      );
      const origFetch = globalThis.fetch;
      let browserRes: Awaited<ReturnType<typeof loadRunAfterlifeResult>>;
      try {
        clearAfterlifeCache(name);
        globalThis.fetch = (async () =>
          new Response(JSON.stringify(rawPayload), { status: 200 })) as typeof fetch;
        browserRes = await loadRunAfterlifeResult(name, { expectedD100Score, expectedTargetDay: 400 });
      } finally {
        clearAfterlifeCache(name);
        globalThis.fetch = origFetch;
      }
      expect(browserRes.status).toBe("ok");
      const browser = browserRes.series as unknown as typeof server;
      for (const candidate of [rechecked as unknown as typeof server, browser]) {
        expect(candidate.valid).toBe(server.valid);
        expect(candidate.contiguous).toBe(server.contiguous);
        expect(candidate.targetDay).toBe(server.targetDay);
        expect(candidate.lastDay).toBe(server.lastDay);
        expect(candidate.regime).toBe(server.regime);
        expect(candidate.stallVerified).toBe(server.stallVerified);
        expect(candidate.accelRatio).toBe(server.accelRatio);
        expect(candidate.malformedReason).toBe(server.malformedReason);
      }
      return server;
    };

    // Boundary 1: Declared `to: 450`, contiguous growth `100..400`
    const s1Raw: Record<string, number> = {};
    for (let d = 100; d <= 400; d++) s1Raw[String(d)] = 100_000 + (d - 100) * 5_000;
    const b1 = await comparePaths("r34-to450-end400", { to: 450, series: s1Raw }, 100_000);
    expect(b1.valid).toBe(true);
    expect(b1.targetDay).toBe(400);
    expect(b1.regime).toBe("linear");

    // Boundary 2: Declared `to: 110`, 10 flat days ending at D110 (`100..110`)
    const s2Raw: Record<string, number> = { "100": 50_000 };
    for (let d = 101; d <= 110; d++) s2Raw[String(d)] = 50_000 + (d - 100) * 10; // +0.02%/day -> 10 consecutive flat days at D110
    const b2 = await comparePaths("r34-to110-flat10", { to: 110, series: s2Raw }, 50_000);
    expect(b2.valid).toBe(true);
    expect(b2.stallVerified).toBe(true);
    expect(b2.regime).toBe("stalled");
    expect(b2.targetDay).toBe(400);

    // Boundary 3: Declared `to: 400`, low fractional scores strictly above `0.1%/day` (`10.00, 10.02, 10.04, ...`)
    const s3Raw: Record<string, number> = {};
    for (let d = 100; d <= 400; d++) s3Raw[String(d)] = Number((10 + (d - 100) * 0.02).toFixed(4));
    const b3 = await comparePaths("r34-fractional-low", { to: 400, series: s3Raw }, 10);
    expect(b3.valid).toBe(true);
    expect(b3.regime).toBe("linear");
    expect(b3.malformedReason).toBeUndefined();

    // 2. Exact ±1 Day 100 baseline tolerance & 0.0015 accelDrift tolerance
    const driftBy2 = classifyAfterlifeSeries(
      "r34-d100-drift2",
      { to: 400, series: s1Raw },
      { expectedD100Score: 100_002, expectedTargetDay: 400 },
    )!;
    expect(driftBy2.valid).toBe(false);
    expect(driftBy2.malformedReason).toBe("d100_baseline_mismatch");
    const driftBy1 = classifyAfterlifeSeries(
      "r34-d100-drift1",
      { to: 400, series: s1Raw },
      { expectedD100Score: 100_001, expectedTargetDay: 400 },
    )!;
    expect(driftBy1.valid).toBe(true);

    const astraRun = enrichRunOption({
      id: "runs/astra-castle-n20-01/export",
      name: "astra-castle-n20-01",
      kind: "real",
      agents: 20,
      days: 100,
      status: "complete",
      modelId: "gpt-6.2-astra",
      finalScore: 100_000,
      afterlifeLastDay: 400,
      afterlifeLastScore: b1.lastScore,
      afterlifeEarlyGain: b1.earlyMeanGain,
      afterlifeLateGain: b1.lateMeanGain,
      afterlifeAccel: 1.003, // 0.003 drift vs b1.accelRatio (1.000) -> caught by 0.0015 tolerance!
      afterlifeRegime: "linear",
    });
    expect(resolvePublishedContinuationSummary(astraRun, b1).catalogMismatch).toBe(true);

    // 3. Sol P1 #2: HTTP 500 continuation load failure propagates into Archive, Fig. 2, Fig. 3, CSV & JSON (NEVER stale 519M!)
    const failedMap = new Map([[astraRun.name, "HTTP 500 loading continuation"]]);
    const archFailed = resolveArchiveRunDisplay(astraRun, null, failedMap.get(astraRun.name));
    expect(archFailed.loadFailed).toBe(true);
    expect(archFailed.scoreText).toBe("…");
    expect(archFailed.badgeLabel).toBe("Load failed");
    const fig3Failed = computeFig3RegimeData([astraRun], undefined, failedMap);
    expect(fig3Failed.plotted).toHaveLength(0);
    expect(fig3Failed.excluded).toHaveLength(1);
    expect(fig3Failed.excluded[0]!.badge).toBe("Load failed");
    expect(selectFig2RepresentativeRuns([astraRun], undefined, failedMap)).toHaveLength(0);
    const csvFailed = buildFindingsCsvRow(astraRun, undefined, null, failedMap.get(astraRun.name));
    expect(csvFailed).toContain(",load_error,false,load_error");
    expect(csvFailed).not.toContain(String(b1.lastScore));
    const jsonFailed = buildFindingsJsonRecord(astraRun, undefined, null, failedMap.get(astraRun.name));
    expect(jsonFailed.afterlifeLastScore).toBeNull();
    expect(jsonFailed.afterlifeRegime).toBe("load_error");
    expect(jsonFailed.exclusionReason).toBe("load_error");

    // 4. Opus P2 #1: Provenance at Day 68 with catalog unavailable (no `day100Score`) NEVER uses Day 68 `614k` as Day 100 baseline!
    const provUnverifiedD68 = buildFullProvenanceText({
      runName: "astra-castle-n20-01",
      title: "GPT-6.2 Astra · Castle",
      labName: "OpenAI",
      rawModel: "gpt-6.2-astra",
      agents: 20,
      days: 100,
      day: 68,
      score: 614_498,
      afterlifeSeries: b1,
    });
    expect(provUnverifiedD68).toContain("Observed Day 68 Score: 614,498");
    expect(provUnverifiedD68).toContain(`Afterlife D400: ${b1.lastScore.toLocaleString("en-US")} (Near-Linear)`);
    expect(provUnverifiedD68).toContain("(Day 100 baseline unverified · catalog unavailable)");
    expect(provUnverifiedD68).not.toContain("Invalid");
  });

  it("ROUND 35 FINAL KNOCKOUT: tracked corpus SHA-256 + 7/52/15/2 & 10/55/9/2 verification, real vite.config summarizeAfterlife parity + accelerating fractional fixture, HTTP 500 & 404 suppression across all 7 surfaces, authoritative Day 100 fallback & causal Act II visuals", async () => {
    const sha256Hex = async (text: string): Promise<string> => {
      const buf = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
      return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
    };

    // 1. Tracked docs/eridu-v11-corpus.json verification (runs strictly from git without needing runs/!)
    const fsSpec = "node:" + "fs";
    const nodeFs = (await import(/* @vite-ignore */ fsSpec)) as {
      readFileSync: (p: URL | string, enc: string) => string;
    };
    const corpusUrl = new URL("../../docs/eridu-v11-corpus.json", import.meta.url);
    const corpusDoc = JSON.parse(nodeFs.readFileSync(corpusUrl, "utf8")) as {
      schemaVersion: string;
      totalCompleteRuns: number;
      totalContinuations: number;
      fullSeriesSha256: string;
      regimeCounts: {
        primary: { accelerating: number; linear: number; decelerating: number; stalled: number };
        symmetric: { accelerating: number; linear: number; decelerating: number; stalled: number };
      };
      runs: CorpusRunRecord[];
    };
    expect(corpusDoc.schemaVersion).toBe("eridu-v11-corpus-1.0");
    expect(corpusDoc.totalCompleteRuns).toBe(98);
    expect(corpusDoc.runs).toHaveLength(98);
    expect(corpusDoc.totalContinuations).toBe(76);

    const recomputedSha = await sha256Hex(canonicalCorpusFullSeriesString(corpusDoc.runs));
    expect(recomputedSha).toBe(corpusDoc.fullSeriesSha256);

    // Mutating ONE Day-399 point changes the full-series SHA-256 digest!
    const mutatedRuns: CorpusRunRecord[] = corpusDoc.runs.map((r) => {
      if (r.name !== "astra-castle-n20-01" || !r.afterlife) return r;
      return {
        ...r,
        afterlife: {
          ...r.afterlife,
          series: r.afterlife.series.map(([d, v]) => (d === 399 ? ([d, v + 1] as const) : ([d, v] as const))),
        },
      };
    });
    const mutatedSha = await sha256Hex(canonicalCorpusFullSeriesString(mutatedRuns));
    expect(mutatedSha).not.toBe(corpusDoc.fullSeriesSha256);

    // Re-classify all 76 continuations directly from corpus series -> exact 7/52/15/2 & 10/55/9/2 counts!
    const primary = { accelerating: 0, linear: 0, decelerating: 0, stalled: 0 };
    const symmetric = { accelerating: 0, linear: 0, decelerating: 0, stalled: 0 };
    let contCount = 0;
    const recordedStops: Record<string, number> = {};
    for (const r of corpusDoc.runs) {
      if (!r.afterlife) continue;
      contCount++;
      const seriesObj: Record<string, number> = {};
      for (const [d, v] of r.afterlife.series) seriesObj[String(d)] = v;
      const cls = classifyAfterlifeSeries(
        r.name,
        { to: r.afterlife.to, series: seriesObj },
        { expectedD100Score: r.score > 0 ? r.score : undefined, expectedTargetDay: 400 },
      )!;
      expect(cls.valid).toBe(true);
      expect(cls.regime).toBe(r.afterlife.regime);
      expect(cls.stallVerified).toBe(r.afterlife.stallVerified);
      if (cls.stallVerified) {
        recordedStops[r.name] = cls.lastDay;
        primary.stalled++;
        symmetric.stalled++;
      } else if (cls.accelRatio != null) {
        if (cls.accelRatio > 1.5) primary.accelerating++;
        else if (cls.accelRatio >= 0.9) primary.linear++;
        else primary.decelerating++;
        if (cls.accelRatio > 1.25) symmetric.accelerating++;
        else if (cls.accelRatio >= 0.8) symmetric.linear++;
        else symmetric.decelerating++;
      }
    }
    expect(contCount).toBe(76);
    expect(recordedStops).toEqual({ "terra-castle-02": 126, "neon-castle-n3-01": 163 });
    expect(primary).toEqual({ accelerating: 7, linear: 52, decelerating: 15, stalled: 2 });
    expect(symmetric).toEqual({ accelerating: 10, linear: 55, decelerating: 9, stalled: 2 });

    // 2. Real vite.config.ts summarizeAfterlifeRaw / summarizeAfterlife parity across all 3 Sol boundaries + accelerating fractional fixture + invalid D450 nulling!
    const viteCfgSpec = "../vite.config" + ".ts";
    const viteCfg = (await import(/* @vite-ignore */ viteCfgSpec)) as {
      summarizeAfterlife: (runName: string, moPath: string, expectedD100Score?: number) => Record<string, unknown> | null;
      summarizeAfterlifeRaw: (
        runName: string,
        raw: { to?: number; series?: Record<string, number> },
        expectedD100Score?: number,
      ) => {
        afterlife_last_day: number | null;
        afterlife_target_day: number;
        afterlife_d100: number | null;
        afterlife_score: number | null;
        afterlife_early_gain: number | null;
        afterlife_late_gain: number | null;
        afterlife_accel: number | null;
        afterlife_regime: string;
        afterlife_stall_verified: boolean;
        afterlife_valid: boolean;
      } | null;
    };
    const { summarizeAfterlife, summarizeAfterlifeRaw } = viteCfg;
    expect(typeof summarizeAfterlife).toBe("function");
    const assertServerBrowserParity = async (
      name: string,
      payload: { to: number; series: Record<string, number> },
      expectedD100Score: number,
    ) => {
      const serverSum = summarizeAfterlifeRaw(name, payload, expectedD100Score)!;
      const origFetch = globalThis.fetch;
      let browserRes: Awaited<ReturnType<typeof loadRunAfterlifeResult>>;
      try {
        clearAfterlifeCache(name);
        globalThis.fetch = (async () =>
          new Response(JSON.stringify(payload), { status: 200 })) as typeof fetch;
        browserRes = await loadRunAfterlifeResult(name, { expectedD100Score, expectedTargetDay: 400 });
      } finally {
        clearAfterlifeCache(name);
        globalThis.fetch = origFetch;
      }
      expect(browserRes.status).toBe("ok");
      const bs = browserRes.series as unknown as {
        valid?: boolean;
        lastDay: number;
        lastScore: number;
        d100Score: number;
        regime: string;
        stallVerified: boolean;
        accelRatio: number | null;
      };
      expect(serverSum.afterlife_valid).toBe(bs.valid !== false);
      expect(serverSum.afterlife_regime).toBe(bs.regime);
      expect(serverSum.afterlife_stall_verified).toBe(bs.stallVerified);
      expect(serverSum.afterlife_accel).toBe(bs.accelRatio);
      if (bs.valid !== false) {
        expect(serverSum.afterlife_last_day).toBe(bs.lastDay);
        expect(serverSum.afterlife_score).toBe(bs.lastScore);
        expect(serverSum.afterlife_d100).toBe(bs.d100Score);
      } else {
        expect(serverSum.afterlife_last_day).toBeNull();
        expect(serverSum.afterlife_d100).toBeNull();
        expect(serverSum.afterlife_score).toBeNull();
      }
      return serverSum;
    };

    // Boundary A: to:450 ending D400
    const sA: Record<string, number> = {};
    for (let d = 100; d <= 400; d++) sA[String(d)] = 100_000 + (d - 100) * 5_000;
    const sumA = await assertServerBrowserParity("r35-to450-d400", { to: 450, series: sA }, 100_000);
    expect(sumA.afterlife_valid).toBe(true);
    expect(sumA.afterlife_regime).toBe("linear");

    // Boundary B: to:110 flat 10d stop
    const sB: Record<string, number> = { "100": 50_000 };
    for (let d = 101; d <= 110; d++) sB[String(d)] = 50_000 + (d - 100) * 10;
    const sumB = await assertServerBrowserParity("r35-to110-stall", { to: 110, series: sB }, 50_000);
    expect(sumB.afterlife_valid).toBe(true);
    expect(sumB.afterlife_stall_verified).toBe(true);
    expect(sumB.afterlife_regime).toBe("stalled");

    // Boundary C: fractional linear (10.00, 10.02...)
    const sC: Record<string, number> = {};
    for (let d = 100; d <= 400; d++) sC[String(d)] = Number((10 + (d - 100) * 0.02).toFixed(4));
    const sumC = await assertServerBrowserParity("r35-frac-linear", { to: 400, series: sC }, 10);
    expect(sumC.afterlife_valid).toBe(true);
    expect(sumC.afterlife_regime).toBe("linear");

    // NEW Accelerating fractional fixture (10.00 growing +0.02/day early, accelerating to +0.03158/day late -> 1.579x; integer rounding would falsely trigger 10-day <0.1% stop!)
    const sAccelFrac: Record<string, number> = { "100": 10 };
    let val = 10;
    for (let d = 101; d <= 130; d++) { val += 0.02; sAccelFrac[String(d)] = Number(val.toFixed(5)); }
    for (let d = 131; d <= 369; d++) { val += 0.025; sAccelFrac[String(d)] = Number(val.toFixed(5)); }
    for (let d = 370; d <= 400; d++) { val += 0.03158; sAccelFrac[String(d)] = Number(val.toFixed(5)); }
    const sumAccelFrac = await assertServerBrowserParity("r35-frac-accel", { to: 400, series: sAccelFrac }, 10);
    expect(sumAccelFrac.afterlife_valid).toBe(true);
    expect(sumAccelFrac.afterlife_regime).toBe("accelerating");
    expect(sumAccelFrac.afterlife_accel).toBe(1.579);

    // Invalid D450 overrun -> null metrics in server summary!
    const sOver: Record<string, number> = {};
    for (let d = 100; d <= 450; d++) sOver[String(d)] = 100_000 + (d - 100) * 5_000;
    const sumOver = await assertServerBrowserParity("r35-overrun-d450", { to: 450, series: sOver }, 100_000);
    expect(sumOver.afterlife_valid).toBe(false);
    expect(sumOver.afterlife_last_day).toBeNull();
    expect(sumOver.afterlife_d100).toBeNull();
    expect(sumOver.afterlife_score).toBeNull();

    // 3. Sol P1 #1: HTTP 500 AND HTTP 404 suppression across ALL 7 surfaces (NEVER leaks stale 519M / 519,490,949!)
    const astra519 = enrichRunOption({
      id: "runs/astra-castle-n20-01/export",
      name: "astra-castle-n20-01",
      kind: "real",
      agents: 20,
      days: 100,
      status: "complete",
      modelId: "gpt-6.2-astra",
      finalScore: 13_780_860,
      afterlifeLastDay: 400,
      afterlifeLastScore: 519_490_949,
      afterlifeEarlyGain: 1_420_000,
      afterlifeLateGain: 1_848_840,
      afterlifeAccel: 1.302,
      afterlifeRegime: "linear",
      afterlifeStallVerified: false,
    });
    expect(isCatalogAdvertisedContinuation(astra519)).toBe(true);

    const errInfo: UnavailableContinuationInfo = { kind: "error", message: "HTTP 500" };
    const missInfo: UnavailableContinuationInfo = { kind: "missing", message: "HTTP 404" };

    for (const [info, expCode, expBadge, expFig3Badge, expProv] of [
      [errInfo, "load_error", "Load failed", "Load failed", "Afterlife: Unavailable (Load failed · endpoint withheld)"],
      [missInfo, "missing_artifact", "Missing", "Missing (404)", "Afterlife: Missing (HTTP 404 · endpoint withheld)"],
    ] as const) {
      const failMap = new Map<string, UnavailableContinuationInfo>([[astra519.name, info]]);
      const pub = resolvePublishedContinuationSummary(astra519, null, info);
      expect(pub.loadFailed).toBe(true);
      expect(pub.finalScore).toBeNull();
      expect(pub.exportRegime).toBe(expCode);

      const arch = resolveArchiveRunDisplay(astra519, null, info);
      expect(arch.score).toBeNull();
      expect(arch.scoreText).toBe("…");
      expect(arch.badgeLabel).toBe(expBadge);

      const fig3 = computeFig3RegimeData([astra519], undefined, failMap);
      expect(fig3.plotted).toHaveLength(0);
      expect(fig3.excluded).toHaveLength(1);
      expect(fig3.excluded[0]!.badge).toBe(expFig3Badge);

      expect(selectFig2RepresentativeRuns([astra519], undefined, failMap)).toHaveLength(0);

      const csv = buildFindingsCsvRow(astra519, undefined, null, info);
      expect(csv).toContain(`,${expCode},false,${expCode}`);
      expect(csv).not.toContain("519490949");

      const json = buildFindingsJsonRecord(astra519, undefined, null, info);
      expect(json.afterlifeLastScore).toBeNull();
      expect(json.afterlifeRegime).toBe(expCode);
      expect(json.exclusionReason).toBe(expCode);

      const prov = buildFullProvenanceText({
        runName: astra519.name,
        title: "GPT-6.2 Astra · Castle",
        labName: "OpenAI",
        rawModel: "gpt-6.2-astra",
        agents: 20,
        days: 100,
        day: 100,
        score: 13_780_860,
        day100Score: 13_780_860,
        afterlifeLastDay: 400,
        afterlifeLastScore: 519_490_949,
        afterlifeRegime: "linear",
        afterlifeSeries: null,
        afterlifeUnavailable: info,
      });
      expect(prov).toContain(expProv);
      expect(prov).not.toContain("519,490,949");
    }

    // resolveMachineDayDisplay on HTTP 404 NEVER leaks catalogFinalScore 519M!
    const missingDisp = resolveMachineDayDisplay({ status: "missing", series: null }, 250, 13_780_860, 519_490_949);
    expect(missingDisp.dayScore).toBeNull();
    expect(missingDisp.catalogFinalScore).toBeNull();

    // 4. Sol P2 #1: resolveAuthoritativeDay100Score NEVER returns Day 68 frame.score (614,498) as finalScore!
    expect(resolveAuthoritativeDay100Score(undefined, 68, 100, 614_498, [])).toBeUndefined();
    expect(resolveAuthoritativeDay100Score(13_780_860, 68, 100, 614_498, [])).toBe(13_780_860);
    expect(resolveAuthoritativeDay100Score(undefined, 100, 100, 13_780_860, [])).toBe(13_780_860);
    expect(
      resolveAuthoritativeDay100Score(undefined, 68, 100, 614_498, [
        { day: 68, score: 614_498, wealth: 0, buildingsValue: 0, workers: 0, policies: 0, ordersSettled: 0, refusals: 0 },
        { day: 100, score: 13_780_860, wealth: 0, buildingsValue: 0, workers: 0, policies: 0, ordersSettled: 0, refusals: 0 },
      ]),
    ).toBe(13_780_860);

    // 5. Opus P2-1: Causal Act II visual state — ZERO future lookahead on Neon D120 or Astra D250, exact endpoint parity at D400!
    // (a) Neon-like stalled series ending D163 (growing D100..D153, flat <0.1%/day D154..D163)
    const neonRaw: Record<string, number> = { "100": 1_000_000 };
    for (let d = 101; d <= 153; d++) neonRaw[String(d)] = 1_000_000 + (d - 100) * 40_000;
    const peakNeon = neonRaw["153"]!;
    for (let d = 154; d <= 163; d++) neonRaw[String(d)] = peakNeon + (d - 153) * 100;
    const neonSeries = classifyAfterlifeSeries("neon-causal-01", { to: 400, series: neonRaw }, { expectedD100Score: 1_000_000, expectedTargetDay: 400 })!;
    expect(neonSeries.stallVerified).toBe(true);
    const neonD120 = computeCausalAct2VisualState(neonSeries, 120, 100);
    expect(neonD120.regime).not.toBe("stalled");
    expect(neonD120.regime).toBe("linear");
    // R36 strictly prefix-invariant causal stall: Day 155 has only 2 flat days -> NOT stalled yet!
    const neonD155 = computeCausalAct2VisualState(neonSeries, 155, 100);
    expect(neonD155.regime).not.toBe("stalled");
    const neonD163 = computeCausalAct2VisualState(neonSeries, 163, 100);
    expect(neonD163.regime).toBe("stalled");

    // (b) Mutating Days 251..400 has ZERO effect on Day 250 causal visual state; Day 400 matches full-run endpoint ratio!
    const d400Base: Record<string, number> = { "100": 100_000 };
    let vBase = 100_000;
    for (let d = 101; d <= 250; d++) { vBase += 5_000; d400Base[String(d)] = vBase; }
    for (let d = 251; d <= 400; d++) { vBase += 9_000; d400Base[String(d)] = vBase; } // accelerates AFTER Day 250 -> 1.8x at D400!
    const d400Alt: Record<string, number> = { ...d400Base };
    let vAlt = d400Base["250"]!;
    for (let d = 251; d <= 400; d++) { vAlt += 2_000; d400Alt[String(d)] = vAlt; } // decelerates AFTER Day 250 -> 0.4x at D400!
    const sBase = classifyAfterlifeSeries("causal-base", { to: 400, series: d400Base }, { expectedD100Score: 100_000, expectedTargetDay: 400 })!;
    const sAlt = classifyAfterlifeSeries("causal-alt", { to: 400, series: d400Alt }, { expectedD100Score: 100_000, expectedTargetDay: 400 })!;

    const baseD250 = computeCausalAct2VisualState(sBase, 250, 100);
    const altD250 = computeCausalAct2VisualState(sAlt, 250, 100);
    expect(baseD250).toEqual(altD250);
    expect(baseD250.regime).toBe("linear");

    const baseD400 = computeCausalAct2VisualState(sBase, 400, 100);
    expect(baseD400.regime).toBe(sBase.regime);
    expect(baseD400.gainRatio).toBe(sBase.accelRatio);
    const altD400 = computeCausalAct2VisualState(sAlt, 400, 100);
    expect(altD400.regime).toBe(sAlt.regime);
    expect(altD400.gainRatio).toBe(sAlt.accelRatio);
  }, 20000);

  it("ROUND 36 PERFECTION: strict prefix-invariant causal stall on tracked Neon/Terra/Astra corpus runs + persisted HTTP 500/404 continuation failures across run switches & recovery clearing", async () => {
    const fsSpec = "node:" + "fs";
    const nodeFs = (await import(/* @vite-ignore */ fsSpec)) as {
      readFileSync: (p: URL | string, enc: string) => string;
    };
    const corpusDoc = JSON.parse(
      nodeFs.readFileSync(new URL("../../docs/eridu-v11-corpus.json", import.meta.url), "utf8"),
    ) as { runs: CorpusRunRecord[] };

    const seriesFromCorpus = (runName: string) => {
      const rec = corpusDoc.runs.find((r) => r.name === runName);
      expect(rec?.afterlife).toBeTruthy();
      const raw: Record<string, number> = {};
      for (const [d, s] of rec!.afterlife!.series) raw[String(d)] = s;
      return classifyAfterlifeSeries(
        runName,
        { to: rec!.afterlife!.to, series: raw },
        { expectedD100Score: rec!.score > 0 ? rec!.score : undefined, expectedTargetDay: 400 },
      )!;
    };
    const prefixUpTo = (s: ReturnType<typeof seriesFromCorpus>, maxDay: number) => ({
      ...s,
      points: s.points.filter((p) => p.day <= maxDay),
    });

    // 1. Strict prefix invariance on real tracked Neon D155/D163, Terra D117/D126, and Astra D250/D400!
    const neon = seriesFromCorpus("neon-castle-n3-01");
    const terra = seriesFromCorpus("terra-castle-02");
    const astra = seriesFromCorpus("astra-castle-n20-01");
    const astraN3 = seriesFromCorpus("astra-castle-n3-02");

    const neon155Full = computeCausalAct2VisualState(neon, 155, 100);
    expect(neon155Full).toEqual(computeCausalAct2VisualState(prefixUpTo(neon, 155), 155, 100));
    expect(neon155Full.regime).toBe("decelerating");

    const neon163Full = computeCausalAct2VisualState(neon, 163, 100);
    expect(neon163Full).toEqual(computeCausalAct2VisualState(prefixUpTo(neon, 163), 163, 100));
    expect(neon163Full.regime).toBe("stalled");

    const terra117Full = computeCausalAct2VisualState(terra, 117, 100);
    expect(terra117Full).toEqual(computeCausalAct2VisualState(prefixUpTo(terra, 117), 117, 100));
    expect(terra117Full.regime).toBe("decelerating");

    const terra126Full = computeCausalAct2VisualState(terra, 126, 100);
    expect(terra126Full).toEqual(computeCausalAct2VisualState(prefixUpTo(terra, 126), 126, 100));
    expect(terra126Full.regime).toBe("stalled");

    const astra250Full = computeCausalAct2VisualState(astra, 250, 100);
    expect(astra250Full).toEqual(computeCausalAct2VisualState(prefixUpTo(astra, 250), 250, 100));
    expect(astra250Full.regime).toBe("linear");

    const astra400Full = computeCausalAct2VisualState(astra, 400, 100);
    expect(astra400Full).toEqual(computeCausalAct2VisualState(prefixUpTo(astra, 400), 400, 100));
    expect(astra400Full.regime).toBe(astra.regime);
    expect(astra400Full.gainRatio).toBe(astra.accelRatio);

    // 2. Sol P1 #2: Persist observed HTTP 404 & HTTP 500 failures across run switches & clear ONLY on successful Retry!
    const astraN3Run = enrichRunOption({
      id: "runs/astra-castle-n3-02/export",
      name: "astra-castle-n3-02",
      kind: "real",
      agents: 3,
      days: 100,
      status: "complete",
      modelId: "gpt-6.2-astra",
      finalScore: 1_183_411,
      afterlifeLastDay: astraN3.lastDay,
      afterlifeLastScore: astraN3.lastScore,
      afterlifeEarlyGain: astraN3.earlyMeanGain,
      afterlifeLateGain: astraN3.lateMeanGain,
      afterlifeAccel: astraN3.accelRatio,
      afterlifeRegime: astraN3.regime,
      afterlifeStallVerified: astraN3.stallVerified,
    });
    const astraN20Run = enrichRunOption({
      id: "runs/astra-castle-n20-01/export",
      name: "astra-castle-n20-01",
      kind: "real",
      agents: 20,
      days: 100,
      status: "complete",
      modelId: "gpt-6.2-astra",
      finalScore: 13_780_860,
      afterlifeLastDay: astra.lastDay,
      afterlifeLastScore: astra.lastScore,
      afterlifeEarlyGain: astra.earlyMeanGain,
      afterlifeLateGain: astra.lateMeanGain,
      afterlifeAccel: astra.accelRatio,
      afterlifeRegime: astra.regime,
      afterlifeStallVerified: astra.stallVerified,
    });

    const asFrameAfterlife = (s: ReturnType<typeof seriesFromCorpus>) =>
      s as unknown as NonNullable<ResearchDayFrame["afterlife"]>;
    const astraFrame = asFrameAfterlife(astra);
    const astraN3Frame = asFrameAfterlife(astraN3);

    // Step A: astra-castle-n3-02 returns HTTP 404 ("missing") while catalog advertised continuation -> persisted!
    let persisted = applyAfterlifeLoadToPersistedMaps(
      { loaded: { [astraN3Run.name]: astraN3Frame }, unavailable: {} },
      astraN3Run.name,
      { status: "missing", series: null },
      isCatalogAdvertisedContinuation(astraN3Run),
    );
    expect(persisted.unavailable[astraN3Run.name]).toEqual({
      kind: "missing",
      message: "HTTP 404 continuation missing",
    });
    expect(persisted.loaded[astraN3Run.name]).toBeUndefined();

    // Step B: Switch active run to astra-castle-n20-01 (loads HTTP 200 ok) -> astra-castle-n3-02 MUST stay Missing!
    persisted = applyAfterlifeLoadToPersistedMaps(
      persisted,
      astraN20Run.name,
      { status: "ok", series: astraFrame },
      isCatalogAdvertisedContinuation(astraN20Run),
    );
    expect(persisted.unavailable[astraN3Run.name]?.kind).toBe("missing");
    expect(persisted.loaded[astraN20Run.name]).toBeTruthy();

    const loadedMapAfterSwitch = new Map(Object.entries(persisted.loaded));
    const failedMapAfterSwitch = new Map(Object.entries(persisted.unavailable));

    const archN3AfterSwitch = resolveArchiveRunDisplay(
      astraN3Run,
      loadedMapAfterSwitch.get(astraN3Run.name),
      failedMapAfterSwitch.get(astraN3Run.name),
    );
    expect(archN3AfterSwitch.loadFailed).toBe(true);
    expect(archN3AfterSwitch.scoreText).toBe("…");
    expect(archN3AfterSwitch.badgeLabel).toBe("Missing");

    const fig3AfterSwitch = computeFig3RegimeData([astraN3Run, astraN20Run], loadedMapAfterSwitch, failedMapAfterSwitch);
    expect(fig3AfterSwitch.plotted.map((p) => p.run.name)).toEqual(["astra-castle-n20-01"]);
    expect(fig3AfterSwitch.excluded.map((e) => [e.run.name, e.badge])).toEqual([["astra-castle-n3-02", "Missing (404)"]]);

    const csvN3AfterSwitch = buildFindingsCsvRow(
      astraN3Run,
      undefined,
      loadedMapAfterSwitch.get(astraN3Run.name),
      failedMapAfterSwitch.get(astraN3Run.name),
    );
    expect(csvN3AfterSwitch).toContain(",missing_artifact,false,missing_artifact");
    expect(csvN3AfterSwitch).not.toContain("224058891");

    const provN3AfterSwitch = buildFullProvenanceText({
      runName: astraN3Run.name,
      title: "GPT-6.2 Astra · Castle",
      labName: "OpenAI",
      rawModel: "gpt-6.2-astra",
      agents: 3,
      days: 100,
      day: 100,
      score: 1_183_411,
      day100Score: 1_183_411,
      afterlifeLastDay: 400,
      afterlifeLastScore: 224_058_891,
      afterlifeRegime: "accelerating",
      afterlifeSeries: loadedMapAfterSwitch.get(astraN3Run.name) ?? null,
      afterlifeUnavailable: failedMapAfterSwitch.get(astraN3Run.name) ?? null,
    });
    expect(provN3AfterSwitch).toContain("Afterlife: Missing (HTTP 404 · endpoint withheld)");
    expect(provN3AfterSwitch).not.toContain("224,058,891");

    // Step C: Retry succeeds (`status === "ok"`) -> clears persisted failure and restores 224M Accelerating!
    persisted = applyAfterlifeLoadToPersistedMaps(
      persisted,
      astraN3Run.name,
      { status: "ok", series: astraN3Frame },
      isCatalogAdvertisedContinuation(astraN3Run),
    );
    expect(persisted.unavailable[astraN3Run.name]).toBeUndefined();
    expect(persisted.loaded[astraN3Run.name]).toBe(astraN3Frame);
    const archN3Recovered = resolveArchiveRunDisplay(
      astraN3Run,
      persisted.loaded[astraN3Run.name],
      persisted.unavailable[astraN3Run.name],
    );
    expect(archN3Recovered.loadFailed).toBe(false);
    expect(archN3Recovered.scoreText).toBe("224M");
    expect(archN3Recovered.badgeLabel).toBe("Accelerating");

    // Step D: HTTP 500 error also persists across run switch & clears cleanly on recovery!
    persisted = applyAfterlifeLoadToPersistedMaps(
      persisted,
      astraN3Run.name,
      { status: "error", series: null, error: "HTTP 500" },
      true,
    );
    expect(persisted.unavailable[astraN3Run.name]).toEqual({ kind: "error", message: "HTTP 500" });
    expect(persisted.loaded[astraN3Run.name]).toBeUndefined();
  });

  it("ROUND 37 FINAL POLISH: fresh-clone missing runs/ returns 200 [] -> bundled Stress Benchmarks, ENOTDIR still throws, and 10 consecutive falling days emit 'reversal' not 'stalled'", async () => {
    const fsSpec = "node:" + "fs";
    const osSpec = "node:" + "os";
    const pathSpec = "node:" + "path";
    const viteCfgSpec = "../vite.config" + ".ts";
    const nodeFs = (await import(/* @vite-ignore */ fsSpec)) as {
      mkdtempSync: (prefix: string) => string;
      writeFileSync: (p: string, data: string, enc: string) => void;
      rmSync: (p: string, opts: { recursive?: boolean; force?: boolean }) => void;
    };
    const nodeOs = (await import(/* @vite-ignore */ osSpec)) as { tmpdir: () => string };
    const nodePath = (await import(/* @vite-ignore */ pathSpec)) as { join: (...parts: string[]) => string };
    const viteCfg = (await import(/* @vite-ignore */ viteCfgSpec)) as {
      listRuns: (dirOverride?: string) => unknown[];
    };

    const tmpRoot = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), "eridu-r37-"));
    const origFetch = globalThis.fetch;
    try {
      // 1a. Missing runs/ directory (fresh git clone -> ENOENT) returns `[]` cleanly!
      const missingDir = nodePath.join(tmpRoot, "does-not-exist-runs");
      const emptyRuns = viteCfg.listRuns(missingDir);
      expect(emptyRuns).toEqual([]);

      // 1b. Client receives `200 []` from `/runs.json` -> returns bundled Stress Benchmarks & auto-resolves cleanly!
      resetRunListCache();
      globalThis.fetch = (async () =>
        new Response(JSON.stringify(emptyRuns), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })) as typeof fetch;
      const available = await listAvailableRuns();
      expect(available.length).toBeGreaterThanOrEqual(2);
      expect(available.some((r) => r.id === "synthetic:n100")).toBe(true);
      expect(available.some((r) => r.id === "synthetic:n37")).toBe(true);
      expect(resolveAutoRunId(available)).toBe("synthetic:n100");

      // 1c. Existing unreadable path (a file passed as dir -> ENOTDIR) MUST still throw!
      const notADir = nodePath.join(tmpRoot, "not-a-dir.txt");
      nodeFs.writeFileSync(notADir, "x", "utf8");
      expect(() => viteCfg.listRuns(notADir)).toThrow();
    } finally {
      resetRunListCache();
      globalThis.fetch = origFetch;
      nodeFs.rmSync(tmpRoot, { recursive: true, force: true });
    }

    // 2. Opus P3-1: 10 consecutive falling days MUST emit "reversal" (NOT "stalled") while staying 100% prefix-invariant!
    const fallingPts: Array<{ day: number; score: number; dailyGain: number }> = [];
    let score = 100_000;
    fallingPts.push({ day: 100, score, dailyGain: 0 });
    for (let d = 101; d <= 130; d++) {
      score += 5_000;
      fallingPts.push({ day: d, score, dailyGain: 5_000 });
    }
    for (let d = 131; d <= 145; d++) {
      score -= 1_000;
      fallingPts.push({ day: d, score, dailyGain: -1_000 });
    }
    const fallingSeries = { points: fallingPts, d100Score: 100_000 };
    const fallD140 = computeCausalAct2VisualState(fallingSeries, 140, 100);
    const fallD140Prefix = computeCausalAct2VisualState(
      { points: fallingPts.filter((p) => p.day <= 140), d100Score: 100_000 },
      140,
      100,
    );
    expect(fallD140).toEqual(fallD140Prefix);
    expect(fallD140.regime).toBe("reversal");
    expect(fallD140.regime).not.toBe("stalled");
  });

  it("ROUND 38 FRESH-CLONE CORPUS & UNIFIED EARLY-STOP REVERSAL: 200 [] hydrates all 98 runs & 76 continuations from tracked corpus with zero /afterlife/ 404s, 10-day falling early stop emits unified 'reversal' across all surfaces, and hasValidAfterlifeTelemetry stays synchronized", async () => {
    const fsSpec = "node:" + "fs";
    const viteCfgSpec = "../vite.config" + ".ts";
    const nodeFs = (await import(/* @vite-ignore */ fsSpec)) as {
      readFileSync: (p: URL | string, enc: string) => string;
    };
    const viteCfg = (await import(/* @vite-ignore */ viteCfgSpec)) as {
      summarizeAfterlifeRaw: (
        runName: string,
        raw: { to?: number; series?: Record<string, number> },
        expectedD100Score?: number,
      ) => {
        afterlife_regime: string;
        afterlife_stall_verified: boolean;
        afterlife_valid: boolean;
        afterlife_last_day: number | null;
      } | null;
    };

    // 1. Sol P1: Fresh git clone (`/runs.json` -> `200 []`) hydrates Findings & Archive from `/corpus/eridu-v11-corpus.json` with ZERO `/afterlife/` network requests!
    const rawCorpusText = nodeFs.readFileSync(new URL("../../docs/eridu-v11-corpus.json", import.meta.url), "utf8");
    const origFetch = globalThis.fetch;
    let afterlifeNetworkHits = 0;
    try {
      resetRunListCache();
      clearAfterlifeCache();
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/runs.json")) {
          return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
        }
        if (url.includes("/corpus/eridu-v11-corpus.json")) {
          return new Response(rawCorpusText, { status: 200, headers: { "Content-Type": "application/json" } });
        }
        if (url.includes("/afterlife/")) {
          afterlifeNetworkHits++;
          return new Response("Not Found", { status: 404 });
        }
        return new Response("Not Found", { status: 404 });
      }) as typeof fetch;

      const hydrated = await listAvailableRuns();
      const summary = countRuns(hydrated);
      expect(summary.aiLabRuns).toHaveLength(98);
      expect(summary.withAfterlife).toHaveLength(76);
      expect(summary.aiLabRuns.every((r) => isCorpusOnlyRun(r))).toBe(true);
      expect(summary.benchmarkRuns.some((r) => r.id === "synthetic:n100")).toBe(true);
      expect(resolveAutoRunId(hydrated)).toBe("synthetic:n100");

      // Findings Fig. 3 & sensitivity reproduce exact 7/52/15/2 & 10/55/9/2 counts directly from hydrated corpus!
      const fig3 = computeFig3RegimeData(summary.withAfterlife);
      const sens = computeRegimeSensitivity(summary.withAfterlife);
      expect(fig3.plotted).toHaveLength(74);
      expect(fig3.excluded).toHaveLength(2);
      expect(fig3.excluded.every((e) => e.regime === "stalled")).toBe(true);
      expect(sens.primary).toEqual({ accelerating: 7, nearLinear: 52, decelerating: 15 });
      expect(sens.symmetric).toEqual({ accelerating: 10, nearLinear: 55, decelerating: 9 });

      // Loading flagship continuation hits pre-seeded corpus memory cache with ZERO `/afterlife/*.json` fetches!
      const astraHydrated = await loadRunAfterlifeResult("astra-castle-n20-01", {
        expectedD100Score: 13_780_860,
        expectedTargetDay: 400,
      });
      expect(astraHydrated.status).toBe("ok");
      expect(astraHydrated.series?.lastScore).toBe(519_490_949);
      expect(afterlifeNetworkHits).toBe(0);
      expect(hydrateCorpusRuns({ runs: [] })).toEqual([]);
    } finally {
      resetRunListCache();
      clearAfterlifeCache();
      globalThis.fetch = origFetch;
    }

    // 2. Sol P2 + Opus P3-1: Continuation ending strictly on 10th consecutive falling day -> unified "reversal" + stallVerified: true across ALL surfaces!
    const fallStopSeries: Record<string, number> = { "100": 100_000 };
    let sc = 100_000;
    for (let d = 101; d <= 130; d++) { sc += 5_000; fallStopSeries[String(d)] = sc; }
    for (let d = 131; d <= 140; d++) { sc -= 1_000; fallStopSeries[String(d)] = sc; } // 10 consecutive falling days ending D140!
    const fallPayload = { to: 400, series: fallStopSeries };

    const clsFall = classifyAfterlifeSeries("r38-fall-stop", fallPayload, { expectedD100Score: 100_000, expectedTargetDay: 400 })!;
    expect(clsFall.valid).toBe(true);
    expect(clsFall.stallVerified).toBe(true);
    expect(clsFall.regime).toBe("reversal");

    const srvFall = viteCfg.summarizeAfterlifeRaw("r38-fall-stop", fallPayload, 100_000)!;
    expect(srvFall.afterlife_valid).toBe(true);
    expect(srvFall.afterlife_stall_verified).toBe(true);
    expect(srvFall.afterlife_regime).toBe("reversal");
    expect(srvFall.afterlife_last_day).toBe(140);

    const causalFall = computeCausalAct2VisualState(clsFall, 140, 100);
    expect(causalFall.regime).toBe("reversal");

    const fallRun = enrichRunOption({
      id: "runs/r38-fall-stop/export",
      name: "r38-fall-stop",
      kind: "real",
      agents: 5,
      days: 100,
      status: "complete",
      modelId: "gpt-6.1-terra",
      finalScore: 100_000,
      afterlifeLastDay: clsFall.lastDay,
      afterlifeLastScore: clsFall.lastScore,
      afterlifeRegime: clsFall.regime,
      afterlifeStallVerified: clsFall.stallVerified,
    });
    const pubFall = resolvePublishedContinuationSummary(fallRun, clsFall);
    expect(pubFall.regime).toBe("reversal");
    expect(pubFall.exportRegime).toBe("reversal");
    expect(pubFall.stallVerified).toBe(true);
    expect(pubFall.isValid).toBe(true);

    const archFall = resolveArchiveRunDisplay(fallRun, clsFall);
    expect(archFall.badgeLabel).toBe("Reversal D140");
    expect(archFall.isValid).toBe(true);

    const dockFall = formatDockMachineChipBadge(fallRun, clsFall);
    expect(dockFall.text).toBe("Reversal D140");

    const fig3Fall = computeFig3RegimeData([fallRun], new Map([[fallRun.name, clsFall]]));
    expect(fig3Fall.plotted).toHaveLength(0);
    expect(fig3Fall.excluded).toHaveLength(1);
    expect(fig3Fall.excluded[0]!.regime).toBe("reversal");
    expect(fig3Fall.excluded[0]!.badge).toBe("Reversal D140");

    const csvFall = buildFindingsCsvRow(fallRun, undefined, clsFall);
    expect(csvFall).toContain(",reversal,true,early_stop_day_140");
    const jsonFall = buildFindingsJsonRecord(fallRun, undefined, clsFall);
    expect(jsonFall.afterlifeRegime).toBe("reversal");
    expect(jsonFall.afterlifeStallVerified).toBe(true);
    expect(jsonFall.exclusionReason).toBe("early_stop_day_140");

    // 3. Opus P3-3: Single shared `hasValidAfterlifeTelemetry` helper stays synchronized across Banner, Overview & Dock!
    expect(hasValidAfterlifeTelemetry({ status: "ok" }, clsFall)).toBe(true);
    expect(hasValidAfterlifeTelemetry({ status: "error" }, clsFall)).toBe(false);
    expect(hasValidAfterlifeTelemetry({ status: "invalid" }, clsFall)).toBe(false);
    expect(hasValidAfterlifeTelemetry({ status: "missing" }, null)).toBe(false);
    expect(hasValidAfterlifeTelemetry({ status: "ok" }, null)).toBe(false);
  });

  it("FINAL OSS POLISH: HTTP 404 on /runs.json hydrates 98 corpus runs while HTTP 500 still throws, ?run=corpus-id resolves cleanly to corpus notice while nonexistent run stays broken-run error, and Fig. 2 tooltip/legend emit 'Reversal D140'", async () => {
    const fsSpec = "node:" + "fs";
    const nodeFs = (await import(/* @vite-ignore */ fsSpec)) as {
      readFileSync: (p: URL | string, enc: string) => string;
    };
    const rawCorpusText = nodeFs.readFileSync(new URL("../../docs/eridu-v11-corpus.json", import.meta.url), "utf8");
    const origFetch = globalThis.fetch;
    try {
      // 1a. Plain static hosting where `/runs.json` returns HTTP 404 -> cleanly hydrates all 98 corpus runs!
      resetRunListCache();
      clearAfterlifeCache();
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/runs.json")) return new Response("Not Found", { status: 404 });
        if (url.includes("/corpus/eridu-v11-corpus.json")) {
          return new Response(rawCorpusText, { status: 200, headers: { "Content-Type": "application/json" } });
        }
        return new Response("Not Found", { status: 404 });
      }) as typeof fetch;

      const staticRuns = await listAvailableRuns();
      expect(countRuns(staticRuns).aiLabRuns).toHaveLength(98);
      expect(resolveAutoRunId(staticRuns)).toBe("synthetic:n100");

      // 2. Corpus-only share links (?run=astra-castle-n20-01) resolve cleanly to synthetic:n100 + corpusOnlyRunName,
      //    while genuine nonexistent IDs (?run=nonexistent-test-run-404) stay broken-run targets!
      const corpusLinkByName = resolveInitialSource(staticRuns, "astra-castle-n20-01");
      expect(corpusLinkByName).toEqual({
        sourceId: "synthetic:n100",
        defaultDay: 18,
        corpusOnlyRunName: "astra-castle-n20-01",
      });
      const corpusLinkById = resolveInitialSource(staticRuns, "runs/astra-castle-n20-01/export");
      expect(corpusLinkById).toEqual({
        sourceId: "synthetic:n100",
        defaultDay: 18,
        corpusOnlyRunName: "astra-castle-n20-01",
      });
      const nonexistentLink = resolveInitialSource(staticRuns, "nonexistent-test-run-404");
      expect(nonexistentLink).toEqual({
        sourceId: "nonexistent-test-run-404",
        defaultDay: 100,
      });
      expect(nonexistentLink.corpusOnlyRunName).toBeUndefined();

      // 1b. HTTP 500 on `/runs.json` MUST still throw loudly (genuine catalog failure)!
      resetRunListCache();
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        if (String(input).includes("/runs.json")) return new Response("Server Error", { status: 500 });
        return new Response("Not Found", { status: 404 });
      }) as typeof fetch;
      await expect(listAvailableRuns()).rejects.toThrow(/HTTP 500/);
    } finally {
      resetRunListCache();
      clearAfterlifeCache();
      globalThis.fetch = origFetch;
    }

    // 3. Fig. 2 tooltip & legend emit "Reversal D140" for a verified 10-day falling early stop and "Stalled D163" for Neon!
    const fallStopRaw: Record<string, number> = { "100": 100_000 };
    let sc = 100_000;
    for (let d = 101; d <= 130; d++) { sc += 5_000; fallStopRaw[String(d)] = sc; }
    for (let d = 131; d <= 140; d++) { sc -= 1_000; fallStopRaw[String(d)] = sc; }
    const fallSeries = classifyAfterlifeSeries("r38-fig2-fall", { to: 400, series: fallStopRaw }, { expectedD100Score: 100_000, expectedTargetDay: 400 })!;
    const fig2Fall = formatFig2SeriesStatus(fallSeries);
    expect(fig2Fall.effRegime).toBe("reversal");
    expect(fig2Fall.tooltipRegimeLabel).toBe("Reversal D140");
    expect(fig2Fall.legendLabel).toBe("Reversal D140");

    const flatStopRaw: Record<string, number> = { "100": 100_000 };
    let fs2 = 100_000;
    for (let d = 101; d <= 153; d++) { fs2 += 1_000; flatStopRaw[String(d)] = fs2; }
    for (let d = 154; d <= 163; d++) { fs2 += 10; flatStopRaw[String(d)] = fs2; }
    const flatSeries = classifyAfterlifeSeries("r38-fig2-flat", { to: 400, series: flatStopRaw }, { expectedD100Score: 100_000, expectedTargetDay: 400 })!;
    const fig2Flat = formatFig2SeriesStatus(flatSeries);
    expect(fig2Flat.effRegime).toBe("stalled");
    expect(fig2Flat.tooltipRegimeLabel).toBe("Stalled D163");
    expect(fig2Flat.legendLabel).toBe("Stalled D163");
  });

  it("Round 3 OpenEridu: Coin color passes CIE ΔE2000 >= 20.0 + WCAG dark/light contrast, resolvePublicUrl supports subpaths, and self_reported badge is preserved", () => {
    // 1. Coin color mathematical audit: CIE ΔE2000 >= 20.0 vs ALL other commodities + WCAG dark (#181412 >= 3.5) & light (#efe7db >= 3.0)
    const hexToRgb = (hex: string): [number, number, number] => {
      const n = parseInt(hex.replace("#", ""), 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    };
    const relLum = (hex: string): number => {
      const [r, g, b] = hexToRgb(hex).map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
      }) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const wcagContrast = (a: string, b: string): number => {
      const la = relLum(a);
      const lb = relLum(b);
      return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    };
    const rgbToLab = (hex: string): [number, number, number] => {
      const [r, g, b] = hexToRgb(hex).map((v) => {
        const c = v / 255;
        return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
      }) as [number, number, number];
      const x = (r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047;
      const y = (r * 0.2126729 + g * 0.7151522 + b * 0.0721750) / 1.0;
      const z = (r * 0.0193339 + g * 0.1191920 + b * 0.9503041) / 1.08883;
      const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
      const fx = f(x);
      const fy = f(y);
      const fz = f(z);
      return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
    };
    const deltaE2000 = (h1: string, h2: string): number => {
      const [L1, a1, b1] = rgbToLab(h1);
      const [L2, a2, b2] = rgbToLab(h2);
      const avgL = (L1 + L2) / 2;
      const C1 = Math.hypot(a1, b1);
      const C2 = Math.hypot(a2, b2);
      const avgC = (C1 + C2) / 2;
      const G = 0.5 * (1 - Math.sqrt(Math.pow(avgC, 7) / (Math.pow(avgC, 7) + Math.pow(25, 7))));
      const a1p = a1 * (1 + G);
      const a2p = a2 * (1 + G);
      const C1p = Math.hypot(a1p, b1);
      const C2p = Math.hypot(a2p, b2);
      const avgCp = (C1p + C2p) / 2;
      const h1p = ((Math.atan2(b1, a1p) * 180) / Math.PI + 360) % 360;
      const h2p = ((Math.atan2(b2, a2p) * 180) / Math.PI + 360) % 360;
      const dLp = L2 - L1;
      const dCp = C2p - C1p;
      let dhp = 0;
      if (C1p * C2p !== 0) {
        if (Math.abs(h2p - h1p) <= 180) dhp = h2p - h1p;
        else if (h2p - h1p > 180) dhp = h2p - h1p - 360;
        else dhp = h2p - h1p + 360;
      }
      const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp * Math.PI) / 360);
      let avgHp = h1p + h2p;
      if (C1p * C2p !== 0) {
        if (Math.abs(h1p - h2p) <= 180) avgHp = (h1p + h2p) / 2;
        else if (h1p + h2p < 360) avgHp = (h1p + h2p + 360) / 2;
        else avgHp = (h1p + h2p - 360) / 2;
      }
      const T =
        1 -
        0.17 * Math.cos(((avgHp - 30) * Math.PI) / 180) +
        0.24 * Math.cos((2 * avgHp * Math.PI) / 180) +
        0.32 * Math.cos(((3 * avgHp + 6) * Math.PI) / 180) -
        0.2 * Math.cos(((4 * avgHp - 63) * Math.PI) / 180);
      const dTheta = 30 * Math.exp(-Math.pow((avgHp - 275) / 25, 2));
      const RC = 2 * Math.sqrt(Math.pow(avgCp, 7) / (Math.pow(avgCp, 7) + Math.pow(25, 7)));
      const SL = 1 + (0.015 * Math.pow(avgL - 50, 2)) / Math.sqrt(20 + Math.pow(avgL - 50, 2));
      const SC = 1 + 0.045 * avgCp;
      const SH = 1 + 0.015 * avgCp * T;
      const RT = -Math.sin((2 * dTheta * Math.PI) / 180) * RC;
      return Math.sqrt(
        Math.pow(dLp / SL, 2) +
          Math.pow(dCp / SC, 2) +
          Math.pow(dHp / SH, 2) +
          RT * (dCp / SC) * (dHp / SH),
      );
    };

    const coinHex = commodityColor("coin");
    expect(coinHex).toBe(`#${COMMODITY_HEX.coin!.toString(16).padStart(6, "0")}`);
    expect(coinHex.toLowerCase()).not.toBe("#52525b");
    expect(wcagContrast(coinHex, "#181412")).toBeGreaterThanOrEqual(3.5);
    expect(wcagContrast(coinHex, "#efe7db")).toBeGreaterThanOrEqual(3.0);

    const otherGoods = ["grain", "bread", "bricks", "clay", "timber", "furniture", "flax", "cloth", "wine"] as const;
    for (const g of otherGoods) {
      const de = deltaE2000(coinHex, commodityColor(g));
      expect(de, `CIE ΔE2000(coin=${coinHex}, ${g}=${commodityColor(g)})=${de.toFixed(2)} must be >= 20.0`).toBeGreaterThanOrEqual(20.0);
    }

    // 2. GitHub Pages project-subpath URL resolver (`resolvePublicUrl`)
    expect(resolvePublicUrl("/cities/registry.json", "/")).toBe("/cities/registry.json");
    expect(resolvePublicUrl("/cities/registry.json", "./")).toBe("./cities/registry.json");
    expect(resolvePublicUrl("/cities/registry.json", "/Eridu-e11/")).toBe("/Eridu-e11/cities/registry.json");
    expect(resolvePublicUrl("cities/registry.json", "/Eridu-e11")).toBe("/Eridu-e11/cities/registry.json");
    expect(resolvePublicUrl("/Eridu-e11/cities/registry.json", "/Eridu-e11/")).toBe("/Eridu-e11/cities/registry.json");
    expect(resolvePublicUrl("https://example.com/x.png", "/Eridu-e11/")).toBe("https://example.com/x.png");
    expect(resolvePublicUrl("data:image/png;base64,AAA", "/Eridu-e11/")).toBe("data:image/png;base64,AAA");

    // 3. Honest 3-tier evidence badge hydration (`self_reported` MUST NOT downgrade/upgrade to `verified_vanilla`!)
    const hydrated = hydrateCommunityCities([
      {
        slug: "llm-live-city-03",
        title: "Live LLM Spire",
        author: "Community Researcher",
        verifiedStatus: "self_reported",
        runMode: "llm",
        agents: 8,
        days: 100,
        score: 420_000,
      },
    ]);
    expect(hydrated).toHaveLength(1);
    expect(hydrated[0]!.verifiedStatus).toBe("self_reported");
    expect(hydrated[0]!.runMode).toBe("llm");
    expect(countRuns(hydrated).aiLabRuns).toHaveLength(0);

    // 4. Score -> Max Height logarithmic cap parity (`10k->14m`, `100k->29.5m`, `1M->54m`, `1B->181.5m`, `10B->242m`, `50B->260m`)
    expect(maxHeightForCityScore(10_000)).toBe(14.0);
    expect(maxHeightForCityScore(100_000)).toBe(29.5);
    expect(maxHeightForCityScore(1_000_000)).toBe(54.0);
    expect(maxHeightForCityScore(1_000_000_000)).toBe(181.5);
    expect(maxHeightForCityScore(10_000_000_000)).toBe(242.0);
    expect(maxHeightForCityScore(50_000_000_000)).toBe(260.0);

    // 5. SOL P1-2: Historical Day 30 strictly day-scopes cultural adoptions & built counts (NEVER leaks future Day 65/90 adoptions!)
    const mockBp = {
      spec: {
        id: "bp-day30-ziggurat",
        name: "Cedar Guildhouse",
        tier: 3,
        plan: "rect" as const,
        baseWidth: 16,
        baseDepth: 16,
        sections: [],
        appendages: [],
      },
      authorSeat: "S00",
      originatorSeatId: "S00",
      designedDay: 20,
      computeSpent: 35,
      licenseFeeCoin: 120,
      licenseFeeCompute: 9,
      // End-of-run snapshot metadata contains future Day 65 & Day 90 adopters:
      licensees: ["S02", "S04"],
      adoptedBySeats: ["S02", "S04"],
      adoptionCount: 2,
      builtCount: 3,
      craftScore: 78,
      daylightScore: 72,
      throughputMultiplier: 1.42,
      totalHeightMeters: 18.5,
      blueprintHash: "abc123",
    };
    const mockTowers = [
      { id: "tw-1", blueprintId: "bp-day30-ziggurat", ownerSeat: "S00", authorSeat: "S00", tier: 3, builtDay: 20, level: 1, craftScore: 78, throughputMultiplier: 1.42 },
      { id: "tw-2", blueprintId: "bp-day30-ziggurat", ownerSeat: "S02", authorSeat: "S00", tier: 3, builtDay: 65, level: 1, craftScore: 78, throughputMultiplier: 1.42 },
      { id: "tw-3", blueprintId: "bp-day30-ziggurat", ownerSeat: "S04", authorSeat: "S00", tier: 3, builtDay: 90, level: 1, craftScore: 78, throughputMultiplier: 1.42 },
    ];
    const day30 = scopeBlueprintsToDay([mockBp], mockTowers, 30);
    expect(day30).toHaveLength(1);
    expect(day30[0]!.adoptionCount).toBe(0);
    expect(day30[0]!.adoptedBySeats).toEqual([]);
    expect(day30[0]!.licensees).toEqual([]);
    expect(day30[0]!.builtCount).toBe(1);

    const day70 = scopeBlueprintsToDay([mockBp], mockTowers, 70);
    expect(day70[0]!.adoptionCount).toBe(1);
    expect(day70[0]!.adoptedBySeats).toEqual(["S02"]);
    expect(day70[0]!.builtCount).toBe(2);

    const day100 = scopeBlueprintsToDay([mockBp], mockTowers, 100);
    expect(day100[0]!.adoptionCount).toBe(2);
    expect(day100[0]!.adoptedBySeats).toEqual(["S02", "S04"]);
    expect(day100[0]!.builtCount).toBe(3);

    // 6. SOL P1-3: Replay-verified root `blueprints.json` catalog is strictly AUTHORITATIVE over tampered snapshot copies!
    const tamperedSnapBp = {
      ...mockBp,
      authorSeat: "S09",
      originatorSeatId: "S09",
      computeSpent: 999,
    };
    const chosen = resolveAuthoritativeBlueprints([mockBp], [tamperedSnapBp]);
    expect(chosen).toHaveLength(1);
    expect(chosen[0]!.originatorSeatId).toBe("S00");
    expect(chosen[0]!.computeSpent).toBe(35);
    const scopedFromAuth = scopeBlueprintsToDay(chosen, mockTowers, 30);
    expect(scopedFromAuth[0]!.originatorSeatId).toBe("S00");
    expect(scopedFromAuth[0]!.adoptionCount).toBe(0);
    // Fallback to snapshot blueprints ONLY when root catalog is empty:
    expect(resolveAuthoritativeBlueprints([], [tamperedSnapBp])[0]!.originatorSeatId).toBe("S09");

    // 7. SOL R8 P1-3: Historical day scoping enforces strict integer cutoff even if a legacy/external bundle carries a numeric-string designedDay!
    const futureStringBp = { ...mockBp, designedDay: "65" as unknown as number };
    expect(scopeBlueprintsToDay([futureStringBp], mockTowers, 30)).toHaveLength(0);
    expect(scopeBlueprintsToDay([futureStringBp], mockTowers, 65)).toHaveLength(1);
  });

  it("Timeline playback speeds scale strictly across 1x/2x/4x/8x and runsCatalogSignature prevents spurious poll resets", () => {
    const rate = (spec: { ms: number; step: number }) => (spec.step * 1000) / spec.ms;

    // Act I (100-day run): a calm 8 seconds for each day at 1x, then strictly faster up to a timelapse at 8x
    const a1 = act1PlaybackStepSpec(1, 100);
    const a2 = act1PlaybackStepSpec(2, 100);
    const a4 = act1PlaybackStepSpec(4, 100);
    const a8 = act1PlaybackStepSpec(8, 100);
    expect(rate(a1)).toBeCloseTo(1 / 8, 5);
    expect(rate(a2)).toBeGreaterThan(rate(a1) * 1.8);
    expect(rate(a4)).toBeGreaterThan(rate(a2) * 1.8);
    expect(rate(a8)).toBeGreaterThan(rate(a4) * 1.9);
    // Short sandbox (<=25 days) keeps single-day steps even at 8x
    expect(act1PlaybackStepSpec(8, 12).step).toBe(1);
    expect(rate(act1PlaybackStepSpec(8, 12))).toBeGreaterThan(rate(act1PlaybackStepSpec(4, 12)) * 1.8);

    // Act II (300-day horizon): strictly monotonic across 1x/2x/4x/8x
    const m1 = act2PlaybackStepSpec(1);
    const m2 = act2PlaybackStepSpec(2);
    const m4 = act2PlaybackStepSpec(4);
    const m8 = act2PlaybackStepSpec(8);
    expect(rate(m2)).toBeGreaterThan(rate(m1) * 1.8);
    expect(rate(m4)).toBeGreaterThan(rate(m2) * 1.8);
    expect(rate(m8)).toBeGreaterThan(rate(m4) * 1.8);

    // runsCatalogSignature: equal across cloned identical polls, distinct when a live day or Act II finishes
    const baseRun = {
      id: "runs/astra-contrib-n3-01/live",
      name: "astra-contrib-n3-01",
      kind: "real" as const,
      agents: 3,
      days: 96,
      status: "in progress",
      finalScore: 255375,
    };
    expect(runsCatalogSignature([baseRun])).toBe(runsCatalogSignature([{ ...baseRun }]));
    expect(runsCatalogSignature([baseRun])).not.toBe(runsCatalogSignature([{ ...baseRun, days: 97 }]));
    expect(runsCatalogSignature([baseRun])).not.toBe(runsCatalogSignature([{ ...baseRun, afterlifeLastDay: 400 }]));
  });
});
