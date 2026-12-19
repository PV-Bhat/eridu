/**
 * Project ERiDU — Lazy-Loaded Simulation Archive Modal (RunSelectorFunnelImpl)
 * Split cleanly from run-funnel.tsx so the ~2,200-line archive catalog & its 53 KB CSS
 * stay 0 bytes on the cold boot path (Gates G-P1 & G-P3).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import { fmtStat, type ModelLabId } from "../brand";
import { CORPUS_FACTS } from "../corpus-facts";
import {
  CLASSIC_MAXED_CITY_ID,
  CLASSIC_MAXED_CITY_NAME,
  type ArchitecturalStyleId,
  type RunOption,
} from "../types";
import type { EnrichedRunOption } from "../index";
import { isCorpusOnlyRun, resolvePublicUrl } from "../run-adapter";
import { RIVAL_ALL_LABS_ID } from "../timeline-deck";
import { Button, Separator, TabsList, TabsTrigger } from "./primitives";
import {
  ClassicTempleIcon,
  ChevronDownIcon,
  DEFAULT_RUN_FUNNEL_QUERY,
  FunnelIcon,
  LabLogo,
  OpenEriduSunMark,
  SearchIcon,
  StyleSilhouetteIcon,
  TAG_ORDER,
  defaultRunLink,
  funnelScenarioTag,
  funnelSeedKey,
  funnelTagLabel,
  getLiveRunMeta,
  isReferenceSwarmRun,
  logBarPct,
  resolveSandboxIdentity,
  useFunnelFocusTrap,
  type Facet,
  type FunnelRow,
  type FunnelRunDisplay,
  type FunnelSort,
  type FunnelView,
  type RunFunnelQuery,
  type RunSelectorFunnelProps,
  type StrategicGapStory,
} from "../run-funnel";
import "./run-selector-modal.css";

export function deriveStrategicGapStories(
  rows: readonly { run: EnrichedRunOption; disp: FunnelRunDisplay; tag: string }[],
): StrategicGapStory[] {
  const playable = rows.filter(
    ({ run }) =>
      run.kind === "real" &&
      !run.isSmoke &&
      !run.isCommunityCity &&
      !run.id.startsWith("cities/") &&
      !isCorpusOnlyRun(run),
  );
  if (!playable.length) return [];

  const stories: StrategicGapStory[] = [];
  const usedIds = new Set<string>();
  const usedLabs = new Set<string>();

  // 1. Zero-LLM Machine Peak: flagship swarm-scale (N >= 10 preferred) complete non-stalled Act II leader by final Act II score
  const act2Complete = playable.filter(
    ({ run, disp }) =>
      disp.hasContinuation &&
      disp.isValid &&
      !disp.loadFailed &&
      disp.score != null &&
      disp.score > 0 &&
      !run.afterlifeStalled &&
      !run.afterlifeStallVerified &&
      (disp.lastDay ?? 0) >= 350,
  );
  const act2Swarm = act2Complete.filter(({ run }) => (run.agents ?? 0) >= 10);
  const peakPool = (act2Swarm.length ? act2Swarm : act2Complete).sort((a, b) => {
    const scoreDiff = (b.disp.score ?? 0) - (a.disp.score ?? 0);
    if (scoreDiff !== 0) return scoreDiff;
    const ma = (a.disp.score ?? 0) / Math.max(1, a.run.finalScore);
    const mb = (b.disp.score ?? 0) / Math.max(1, b.run.finalScore);
    return mb - ma;
  });
  const peak = peakPool[0];
  if (peak && peak.disp.score != null) {
    const mult = peak.run.finalScore > 0 ? peak.disp.score / peak.run.finalScore : 0;
    const multTxt = mult >= 100 ? `${Math.round(mult)}×` : `${mult.toFixed(1)}×`;
    const lastDay = peak.disp.lastDay ?? 400;
    usedIds.add(peak.run.id);
    usedLabs.add(peak.run.labId);
    stories.push({
      id: "zero-llm-machine",
      eyebrow: "Autonomous Era Peak",
      title: `${peak.run.modelShort}${peak.run.agents ? ` N=${peak.run.agents}` : ""} Peak`,
      metric: `${fmtStat(peak.disp.score)} · ${multTxt}`,
      caption: `D100→D${lastDay} running on code alone · Top 3 Labs`,
      run: peak.run,
      day: Math.min(251, lastDay),
      era: "machine",
      view: "city",
      productionOpen: true,
      rivalId: RIVAL_ALL_LABS_ID,
      accent: "terra",
    });
  }

  // 2. Supply-Chain Stall: flagship swarm-scale (N >= 10 preferred) verified Act II stall from a distinct lab
  const stallAll = playable.filter(
    ({ run, disp }) =>
      !usedIds.has(run.id) &&
      disp.hasContinuation &&
      disp.isValid &&
      !disp.loadFailed &&
      run.afterlifeStallVerified === true &&
      (disp.lastDay ?? 0) > (run.days || 100),
  );
  const stallSwarm = stallAll.filter(({ run }) => (run.agents ?? 0) >= 10);
  const stallPool = (stallSwarm.length ? stallSwarm : stallAll).sort((a, b) => {
    const da = usedLabs.has(a.run.labId) ? 0 : 1;
    const db = usedLabs.has(b.run.labId) ? 0 : 1;
    return db - da || (b.run.agents ?? 0) - (a.run.agents ?? 0) || (b.run.finalScore ?? 0) - (a.run.finalScore ?? 0);
  });
  const stall = stallPool[0];
  if (stall) {
    const lastDay = stall.disp.lastDay ?? 163;
    usedIds.add(stall.run.id);
    usedLabs.add(stall.run.labId);
    stories.push({
      id: "ceiling-stall",
      eyebrow: "Supply-Chain Stall",
      title: `${stall.run.modelShort}${stall.run.agents ? ` N=${stall.run.agents}` : ""} Stall`,
      metric: `Stalled D${lastDay}`,
      caption: `Policy graph freezes without LLM rescue`,
      run: stall.run,
      day: lastDay,
      era: "machine",
      view: "city",
      productionOpen: true,
      rivalId: RIVAL_ALL_LABS_ID,
      accent: "coral",
    });
  }

  // 3. Cooperative Prompt Scaling: strictly multi-agent (N >= 3) prompt experiment, preferring an unshown lab (e.g. Anthropic Opus 5.5)
  const coopPrompts = playable.filter(
    ({ run, tag }) => !usedIds.has(run.id) && tag === "prompt" && (run.agents ?? 0) >= 3 && (run.finalScore ?? 0) > 0,
  );
  const promptPool = coopPrompts.sort((a, b) => {
    const da = usedLabs.has(a.run.labId) ? 0 : 1;
    const db = usedLabs.has(b.run.labId) ? 0 : 1;
    const sa = (a.run.agents ?? 0) >= 10 ? 1 : 0;
    const sb = (b.run.agents ?? 0) >= 10 ? 1 : 0;
    return db - da || sb - sa || (b.run.finalScore ?? 0) - (a.run.finalScore ?? 0);
  });
  const promptHit = promptPool[0];
  if (promptHit) {
    const baseMatch = playable
      .filter(
        ({ run, tag }) =>
          run.id !== promptHit.run.id &&
          tag !== "prompt" &&
          run.labId === promptHit.run.labId &&
          (promptHit.run.agents == null || run.agents === promptHit.run.agents) &&
          (run.finalScore ?? 0) > 0,
      )
      .sort((a, b) => (b.run.finalScore ?? 0) - (a.run.finalScore ?? 0))[0];
    const lift = baseMatch && baseMatch.run.finalScore > 0 ? promptHit.run.finalScore / baseMatch.run.finalScore : null;
    const metric =
      lift != null && lift >= 1.2
        ? `${lift >= 10 ? lift.toFixed(1) : lift.toFixed(2)}× vs base`
        : `D100 ${fmtStat(promptHit.run.finalScore)}`;
    usedIds.add(promptHit.run.id);
    usedLabs.add(promptHit.run.labId);
    stories.push({
      id: "prompt-scaling",
      eyebrow: "Cooperative Prompt",
      title: `${promptHit.run.modelShort} N=${promptHit.run.agents} Prompt`,
      metric,
      caption: `Swarm trade lift vs same-lab baseline`,
      run: promptHit.run,
      day: promptHit.run.days || 100,
      era: "swarm",
      view: "trade",
      splitCompare: true,
      productionOpen: true,
      rivalId: baseMatch?.run.id ?? RIVAL_ALL_LABS_ID,
      accent: "gold",
    });
  }

  // 4. Swarm Policy Mesh: strongest remaining N >= 10 run, preferring an unshown 4th frontier lab (e.g. Thinking Machines)
  const swarmCandidates = playable
    .filter(({ run }) => !usedIds.has(run.id) && (run.agents ?? 0) >= 10 && (run.finalScore ?? 0) > 0)
    .sort((a, b) => {
      const da = usedLabs.has(a.run.labId) ? 0 : 1;
      const db = usedLabs.has(b.run.labId) ? 0 : 1;
      return db - da || (b.run.agents ?? 0) - (a.run.agents ?? 0) || (b.run.finalScore ?? 0) - (a.run.finalScore ?? 0);
    });
  const swarmHit = swarmCandidates[0];
  if (swarmHit) {
    usedIds.add(swarmHit.run.id);
    usedLabs.add(swarmHit.run.labId);
    stories.push({
      id: "solo-vs-swarm",
      eyebrow: "Swarm Policy Mesh",
      title: `${swarmHit.run.modelShort} N=${swarmHit.run.agents} Mesh`,
      metric: `D100 ${fmtStat(swarmHit.run.finalScore)}`,
      caption: `Split 3D city × live Policy & Signal graph (D55)`,
      run: swarmHit.run,
      day: Math.min(55, swarmHit.run.days || 100),
      era: "swarm",
      view: "policies",
      splitCompare: true,
      productionOpen: false,
      rivalId: null,
      accent: "lapis",
    });
  }

  return stories;
}


function scoreHeightCapMeters(score: number): number {
  if (!Number.isFinite(score) || score <= 10_000) return 14.0;
  const x = Math.log10(Math.max(10_000, score)) - 4.0;
  return Math.round(Math.min(260.0, 14.0 + 11.0 * x + 4.5 * x * x) * 10) / 10;
}

const LAB_PILL_ORDER: readonly { id: ModelLabId; label: string; logo: string; color: string }[] = [
  { id: "openai", label: "OpenAI", logo: resolvePublicUrl("/brand/models/openai.svg"), color: "#3f9c82" },
  { id: "anthropic", label: "Anthropic", logo: resolvePublicUrl("/brand/models/claude-color.svg"), color: "#d4764c" },
  { id: "google", label: "DeepMind", logo: resolvePublicUrl("/brand/models/gemini-color.svg"), color: "#4d8ac4" },
  { id: "thinkingmachines", label: "Thinking Machines", logo: resolvePublicUrl("/brand/models/thinkingmachines.svg"), color: "#c9baa6" },
  { id: "synthetic", label: "Synthetic", logo: resolvePublicUrl("/brand/open-eridu-sun-mark.svg"), color: "#e59a54" },
];

const FUNNEL_SORTS: readonly { id: FunnelSort; label: string; title: string }[] = [
  { id: "score", label: "Top Score", title: "Day 100 settlement score (high → low)" },
  { id: "perAgent", label: "Per-Agent", title: "Day 100 score ÷ agents" },
  { id: "day400", label: "Day 400 Machine", title: "Validated autonomous continuation score" },
  { id: "agents", label: "Agent Count", title: "Largest swarms first" },
  { id: "provider", label: "Provider", title: "Group by AI lab, then model" },
  { id: "newest", label: "Newest", title: "Most recently recorded first" },
];

function rowMatches(row: FunnelRow, q: RunFunnelQuery, needle: string, except?: Facet): boolean {
  const r = row.run;
  if (q.liveOnly && !row.live.isLive) return false;
  if (except !== "lab" && q.lab !== "all" && r.labId !== q.lab) return false;
  if (except !== "agents" && q.agents !== "all" && r.agents !== q.agents) return false;
  if (except !== "seed" && q.seed !== "all" && row.seed !== q.seed) return false;
  if (except !== "tag" && q.tag !== "all" && row.tag !== q.tag) return false;
  if (q.hideSmoke && r.isSmoke && q.lab !== "synthetic" && !needle) return false;
  if (needle && !row.hay.includes(needle)) return false;
  return true;
}

function sortRows(rows: FunnelRow[], q: RunFunnelQuery): FunnelRow[] {
  const byScore = (a: FunnelRow, b: FunnelRow) =>
    b.run.finalScore - a.run.finalScore || b.run.mtime - a.run.mtime || a.run.displayTitle.localeCompare(b.run.displayTitle);
  return rows.sort((a, b) => {
    switch (q.sort) {
      case "newest":
        return b.run.mtime - a.run.mtime || byScore(a, b);
      case "perAgent":
        return b.perAgent - a.perAgent || byScore(a, b);
      case "day400": {
        const sa = a.machineScore ?? -1;
        const sb = b.machineScore ?? -1;
        return sb - sa || byScore(a, b);
      }
      case "agents":
        return (b.run.agents ?? 0) - (a.run.agents ?? 0) || byScore(a, b);
      case "provider":
        return (
          a.run.labName.localeCompare(b.run.labName) ||
          a.run.modelName.localeCompare(b.run.modelName) ||
          (b.run.agents ?? 0) - (a.run.agents ?? 0) ||
          byScore(a, b)
        );
      default:
        if (a.run.kind !== b.run.kind && q.lab === "all") return a.run.kind === "real" ? -1 : 1;
        return byScore(a, b);
    }
  });
}

function formatHeadToHeadGap(
  valA: number | null,
  valB: number | null,
  labelA: string,
  labelB: string,
  suffix: string,
): string | null {
  if (valA == null || valB == null || !Number.isFinite(valA) || !Number.isFinite(valB) || valA <= 0 || valB <= 0) {
    return null;
  }
  const aLeads = valA >= valB;
  const ratio = aLeads ? valA / valB : valB / valA;
  if (ratio < 1.03) return `Even ${suffix}`;
  const leader = aLeads ? labelA : labelB;
  const mult =
    ratio >= 1000
      ? `${(ratio / 1000).toFixed(1)}k×`
      : ratio >= 10
        ? `${Math.round(ratio)}×`
        : `${ratio.toFixed(1)}×`;
  return `${leader} ${mult} ${suffix}`;
}

export function RunSelectorFunnelImpl({
  runs,
  activeSourceId,
  enrichRun,
  resolveDisplay,
  buildRunLink = defaultRunLink,
  catalogError = null,
  onRetryCatalog,
  onSelectRun,
  onPreviewRun,
  onCompareRuns,
  onLaunchStory,
  onSelectClassicMetropolis,
  onSelectMaxedStyleCity,
  onOpenNewRun,
  activeLiveCount,
  onOpenFindings,
  onClose,
  initialQuery,
  initialView = "list",
  theme,
}: RunSelectorFunnelProps) {
  const [query, setQuery] = useState<RunFunnelQuery>(() => ({ ...DEFAULT_RUN_FUNNEL_QUERY, ...initialQuery }));
  const [activeTab, setActiveTab] = useState<"all" | "featured" | "live" | "community" | "compare">(() =>
    initialQuery?.liveOnly ? "live" : "all",
  );
  const [view, setView] = useState<FunnelView>(initialView);
  const [selectedId, setSelectedId] = useState<string | null>(activeSourceId || null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [submitGuideOpen, setSubmitGuideOpen] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [refineOpen, setRefineOpen] = useState(false);
  const [kbIndex, setKbIndex] = useState<number>(-1);
  const patch = useCallback((p: Partial<RunFunnelQuery>) => setQuery((cur) => ({ ...cur, ...p })), []);

  const previewRun = useCallback(
    (runId: string | null) => {
      onPreviewRun?.(runId);
    },
    [onPreviewRun],
  );

  useEffect(() => {
    return () => {
      onPreviewRun?.(null);
    };
  }, [onPreviewRun]);

  useFunnelFocusTrap(dialogRef, true, onClose);
  useEffect(() => {
    searchRef.current?.focus();
  }, []);

  // Enrich + resolve ONCE per catalog / resolver change.
  const rows = useMemo<FunnelRow[]>(
    () =>
      runs.map((raw) => {
        const run = enrichRun(raw);
        const disp = resolveDisplay(run);
        const machineScore =
          disp.hasContinuation && disp.isValid && !disp.loadFailed && disp.score != null ? disp.score : null;
        const tag = funnelScenarioTag(run);
        const seed = funnelSeedKey(run);
        const perAgent = run.finalScore > 0 && run.agents && run.agents > 0 ? run.finalScore / run.agents : 0;
        const live = getLiveRunMeta(run);
        const hay = [
          run.displayTitle,
          run.displaySubtitle,
          run.modelName,
          run.modelShort,
          run.rawModel,
          run.labName,
          run.labShort,
          run.scenario,
          funnelTagLabel(tag),
          run.name,
          run.id,
          run.seed ?? "",
          seed ? `#${seed} seed ${seed}` : "",
          run.agents != null ? `n${run.agents} n=${run.agents} ${run.agents} agents` : "",
          disp.badgeLabel,
          live.isLive ? `live streaming in progress d${live.committed}` : "",
          run.isCommunityCity ? "openeridu community city skyscraper" : "",
          run.submissionAuthor ?? "",
          run.submissionTagline ?? "",
          run.verifiedStatus ?? "",
          run.cityThemeName ?? "",
          run.highestTier != null ? `tier ${run.highestTier} t${run.highestTier}` : "",
          ...(run.customMods ?? []),
        ]
          .join(" ")
          .toLowerCase();
        return { run, tag, seed, hay, disp, machineScore, perAgent, live };
      }),
    [runs, enrichRun, resolveDisplay],
  );

  const liveRows = useMemo(
    () =>
      rows
        .filter((row) => row.live.isLive)
        .sort((a, b) => (b.run.mtime ?? 0) - (a.run.mtime ?? 0) || b.live.committed - a.live.committed),
    [rows],
  );
  const liveTotalCount = activeLiveCount ?? liveRows.length;

  const needle = query.search.trim().toLowerCase();

  const visible = useMemo(
    () => sortRows(rows.filter((row) => rowMatches(row, query, needle)), query),
    [rows, query, needle],
  );

  const selectedRow = useMemo(() => {
    if (!visible.length) return null;
    if (selectedId) {
      const hit = visible.find((r) => r.run.id === selectedId);
      if (hit) return hit;
    }
    const activeHit = visible.find((r) => r.run.id === activeSourceId);
    return activeHit ?? visible[0] ?? null;
  }, [visible, selectedId, activeSourceId]);

  useEffect(() => {
    setKbIndex(-1);
  }, [query, activeTab, view]);

  // C3-EX-3: Curated "Strategic Gap Stories" derived strictly from live validated playable runs.
  const gapStories = useMemo(() => {
    const all = deriveStrategicGapStories(rows);
    if (!needle) return all;
    return all.filter((s) =>
      `${s.eyebrow} ${s.title} ${s.metric} ${s.caption} ${s.run.modelName} ${s.run.labName} ${s.run.name}`
        .toLowerCase()
        .includes(needle),
    );
  }, [rows, needle]);

  const launchStory = useCallback(
    (story: StrategicGapStory) => {
      if (onLaunchStory) {
        onLaunchStory(story);
        onClose();
        return;
      }
      onSelectRun(story.run);
      onClose();
    },
    [onLaunchStory, onSelectRun, onClose],
  );

  // Faceted live counts: each facet counts matches against ALL OTHER active filters.
  const facets = useMemo(() => {
    const lab = new Map<string, number>();
    const agents = new Map<number, number>();
    const seed = new Map<string, number>();
    const tag = new Map<string, number>();
    let labAll = 0;
    let agentsAll = 0;
    let seedAll = 0;
    let tagAll = 0;
    for (const row of rows) {
      if (rowMatches(row, query, needle, "lab")) {
        labAll++;
        lab.set(row.run.labId, (lab.get(row.run.labId) ?? 0) + 1);
      }
      if (rowMatches(row, query, needle, "agents")) {
        agentsAll++;
        if (row.run.agents != null) agents.set(row.run.agents, (agents.get(row.run.agents) ?? 0) + 1);
      }
      if (rowMatches(row, query, needle, "seed")) {
        seedAll++;
        if (row.seed) seed.set(row.seed, (seed.get(row.seed) ?? 0) + 1);
      }
      if (rowMatches(row, query, needle, "tag")) {
        tagAll++;
        tag.set(row.tag, (tag.get(row.tag) ?? 0) + 1);
      }
    }
    return { lab, agents, seed, tag, labAll, agentsAll, seedAll, tagAll };
  }, [rows, query, needle]);

  // Catalog-wide option universes (stable chip sets; counts go to 0 rather than chips disappearing mid-funnel).
  const universe = useMemo(() => {
    const labMeta = new Map<string, { id: ModelLabId; label: string; logo: string; color: string }>();
    for (const p of LAB_PILL_ORDER) labMeta.set(p.id, { ...p });
    const extraLabs: ModelLabId[] = [];
    const presentLabs = new Set<string>();
    const scales = new Set<number>();
    const seeds = new Set<string>();
    const tags = new Set<string>();
    for (const row of rows) {
      const r = row.run;
      // Community Open Eridu cities have their own dedicated "Open Eridu Cities" chip — never emit a duplicate Provider pill!
      if (!r.isCommunityCity && !r.id.startsWith("cities/")) {
        presentLabs.add(r.labId);
        if (!labMeta.has(r.labId)) {
          labMeta.set(r.labId, { id: r.labId, label: r.labShort || r.labName, logo: r.labLogo, color: r.labColor });
          extraLabs.push(r.labId);
        } else {
          const m = labMeta.get(r.labId)!;
          if (r.labLogo) m.logo = r.labLogo;
          if (r.labColor) m.color = r.labColor;
        }
      }
      if (r.agents != null) scales.add(r.agents);
      if (row.seed) seeds.add(row.seed);
      tags.add(row.tag);
    }
    const labs = [...LAB_PILL_ORDER.map((p) => p.id), ...extraLabs]
      .filter((id) => presentLabs.has(id))
      .map((id) => labMeta.get(id)!);
    const seedList = [...seeds].sort((a, b) => {
      const na = Number(a);
      const nb = Number(b);
      if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
      return a.localeCompare(b);
    });
    const tagList = [...tags].sort((a, b) => {
      const ia = TAG_ORDER.indexOf(a);
      const ib = TAG_ORDER.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b);
    });
    return { labs, labMeta, scales: [...scales].sort((a, b) => a - b), seeds: seedList, tags: tagList };
  }, [rows]);

  // Header arithmetic (matches countRuns / computeArchiveCounts semantics).
  const counts = useMemo(() => {
    let aiLabRuns = 0;
    let communityCities = 0;
    let smoke = 0;
    let benchmarks = 0;
    const labs = new Set<string>();
    for (const { run } of rows) {
      if (run.isCommunityCity || run.id.startsWith("cities/")) communityCities++;
      else if (run.kind === "synthetic") benchmarks++;
      else if (run.isSmoke) smoke++;
      else {
        aiLabRuns++;
        if (run.labId !== "unknown" && run.labId !== "synthetic") labs.add(run.labId);
      }
    }
    return { aiLabRuns, communityCities, labCount: labs.size, smoke, benchmarks, total: rows.length };
  }, [rows]);

  // ONE global log scale across the entire catalog.
  const { gMin, gMax } = useMemo(() => {
    const scores = rows.map((r) => r.run.finalScore).filter((s) => s > 0);
    return {
      gMin: scores.length ? Math.min(...scores) : 100,
      gMax: scores.length ? Math.max(...scores) : 14_000_000,
    };
  }, [rows]);

  const select = (run: EnrichedRunOption) => {
    onSelectRun(run);
    onClose();
  };

  const toggleCompare = useCallback((e: Event, runId: string) => {
    e.stopPropagation();
    setCompareIds((cur) => {
      if (cur.includes(runId)) return cur.filter((id) => id !== runId);
      if (cur.length < 2) return [...cur, runId];
      return [cur[0]!, runId];
    });
  }, []);

  const swapCompare = useCallback(() => {
    setCompareIds((cur) => (cur.length === 2 ? [cur[1]!, cur[0]!] : cur));
  }, []);

  const clearCompare = useCallback(() => setCompareIds([]), []);

  const { compareA, compareB } = useMemo(() => {
    const byId = new Map(rows.map((r) => [r.run.id, r] as const));
    return {
      compareA: compareIds[0] ? byId.get(compareIds[0]) ?? null : null,
      compareB: compareIds[1] ? byId.get(compareIds[1]) ?? null : null,
    };
  }, [rows, compareIds]);

  const launchCompare = useCallback(() => {
    if (!compareA || !compareB) return;
    if (onCompareRuns) {
      onCompareRuns(compareA.run, compareB.run);
      onClose();
      return;
    }
    onSelectRun(compareA.run);
    onClose();
  }, [compareA, compareB, onCompareRuns, onSelectRun, onClose]);

  const copyRunLink = async (e: Event, run: EnrichedRunOption) => {
    e.stopPropagation();
    const url =
      run.isCommunityCity && run.communitySlug
        ? `${location.origin}${location.pathname}?city=${encodeURIComponent(run.communitySlug)}`
        : buildRunLink(run.name);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(run.id);
      window.setTimeout(() => setCopiedId((cur) => (cur === run.id ? null : cur)), 1600);
    } catch {
      // Only confirm "Copied!" after the clipboard write actually resolves.
    }
  };

  const resetFunnel = (showAll = false) =>
    setQuery((cur) => ({ ...DEFAULT_RUN_FUNNEL_QUERY, sort: cur.sort, hideSmoke: showAll ? false : true }));

  const activeChips: Array<{ key: string; label: string; clear: () => void; color?: string }> = [];
  if (query.liveOnly) {
    activeChips.push({ key: "live", label: "Live Now", color: "#e87a4f", clear: () => patch({ liveOnly: false }) });
  }
  if (query.lab !== "all") {
    const m = universe.labMeta.get(query.lab);
    activeChips.push({ key: "lab", label: m?.label ?? query.lab, color: m?.color, clear: () => patch({ lab: "all" }) });
  }
  if (query.agents !== "all") {
    activeChips.push({ key: "agents", label: `${query.agents} ${query.agents === 1 ? "agent" : "agents"}`, clear: () => patch({ agents: "all" }) });
  }
  if (query.seed !== "all") activeChips.push({ key: "seed", label: `Seed #${query.seed}`, clear: () => patch({ seed: "all" }) });
  if (query.tag !== "all") activeChips.push({ key: "tag", label: funnelTagLabel(query.tag), clear: () => patch({ tag: "all" }) });
  if (needle) activeChips.push({ key: "search", label: `“${query.search.trim()}”`, clear: () => patch({ search: "" }) });
  if (!query.hideSmoke && counts.smoke > 0) activeChips.push({ key: "smoke", label: "Smoke tests shown", clear: () => patch({ hideSmoke: true }) });

  const launchClassicMetropolis = useCallback(() => {
    if (onSelectClassicMetropolis) {
      onSelectClassicMetropolis();
      onClose();
      return;
    }
    if (onSelectMaxedStyleCity) {
      onSelectMaxedStyleCity("aqueduct_conservatory");
      onClose();
      return;
    }
    const existing = runs.find((r) => r.id === CLASSIC_MAXED_CITY_ID);
    onSelectRun(
      existing ?? {
        id: CLASSIC_MAXED_CITY_ID,
        name: CLASSIC_MAXED_CITY_ID,
        kind: "synthetic",
        agents: 12,
        days: 100,
        status: "complete",
        displayTitle: CLASSIC_MAXED_CITY_NAME,
        scenario: "Classic ERiDU L1–L10",
      },
    );
    onClose();
  }, [onSelectClassicMetropolis, onSelectMaxedStyleCity, onSelectRun, onClose, runs]);

  const onDialogKeyDown = (e: KeyboardEvent) => {
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key === "1") {
      e.preventDefault();
      e.stopPropagation();
      launchClassicMetropolis();
      return;
    }
    const t = e.target as HTMLElement | null;
    const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
    if (e.key === "/" && !typing) {
      e.preventDefault();
      searchRef.current?.focus();
      searchRef.current?.select();
      return;
    }
    if (activeTab === "all" && visible.length > 0 && !typing) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setKbIndex((cur) => {
          const next = cur < 0 ? 0 : Math.min(visible.length - 1, cur + 1);
          const targetRun = visible[next]?.run;
          if (targetRun) {
            setSelectedId(targetRun.id);
            previewRun(targetRun.id);
            dialogRef.current?.querySelector<HTMLElement>(`[data-archive-run="${CSS.escape(targetRun.name)}"]`)?.scrollIntoView({ block: "nearest" });
          }
          return next;
        });
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setKbIndex((cur) => {
          const next = cur <= 0 ? 0 : cur - 1;
          const targetRun = visible[next]?.run;
          if (targetRun) {
            setSelectedId(targetRun.id);
            previewRun(targetRun.id);
            dialogRef.current?.querySelector<HTMLElement>(`[data-archive-run="${CSS.escape(targetRun.name)}"]`)?.scrollIntoView({ block: "nearest" });
          }
          return next;
        });
        return;
      }
      if (e.key === "Enter" && selectedRow) {
        const tag = t?.tagName;
        if (tag !== "BUTTON" && tag !== "SELECT" && tag !== "A") {
          e.preventDefault();
          select(kbIndex >= 0 && kbIndex < visible.length ? visible[kbIndex]!.run : selectedRow.run);
        }
      }
    }
  };

  return (
    <div class="rf-backdrop" data-theme={theme} onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        class="rf-funnel"
        data-theme={theme}
        role="dialog"
        aria-modal="true"
        aria-label="Open Eridu Simulation Archive"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onDialogKeyDown}
      >
        {/* ── Header: emblem · title · consistent count · search · actions · close ── */}
        <header class="rf-head">
          <div class="rf-head-brand">
            <span class="rf-emblem" aria-hidden="true">
              <OpenEriduSunMark width={24} height={22} />
            </span>
            <div class="rf-head-titles">
              <h2>Branch Atlas</h2>
              <small aria-live="polite">
                {(() => {
                  const poolTotal = query.hideSmoke ? Math.max(0, counts.total - counts.smoke) : counts.total;
                  const narrowed = visible.length !== poolTotal || activeChips.length > 0;
                  return narrowed ? (
                    <>
                      Showing <b>{visible.length}</b> of {poolTotal} · Corpus: <b>{CORPUS_FACTS.totalCompleteRuns}</b> complete ({CORPUS_FACTS.totalStandardRuns} standard · {CORPUS_FACTS.totalContribRuns} cooperative · {CORPUS_FACTS.totalContinuations} continuations) · <b>{CORPUS_FACTS.modelCount}</b> models · <b>{CORPUS_FACTS.labCount}</b> labs
                    </>
                  ) : (
                    <>
                      <b>{CORPUS_FACTS.totalCompleteRuns}</b> complete worlds ({CORPUS_FACTS.totalStandardRuns} standard · {CORPUS_FACTS.totalContribRuns} cooperative · {CORPUS_FACTS.totalContinuations} continuations) · <b>{CORPUS_FACTS.modelCount}</b> models · <b>{CORPUS_FACTS.labCount}</b> labs
                    </>
                  );
                })()}
              </small>
            </div>
          </div>
          <label class="rf-search">
            <SearchIcon />
            <input
              ref={searchRef}
              type="search"
              placeholder="Search runs, models, labs, seeds…"
              aria-label="Search simulation archive"
              value={query.search}
              onInput={(e) => patch({ search: (e.currentTarget as HTMLInputElement).value })}
            />
            <kbd aria-hidden="true">/</kbd>
          </label>
          <div class="rf-head-actions">
            {onOpenNewRun && (
              <button
                type="button"
                class="rf-new-run-btn"
                onClick={() => {
                  onClose();
                  onOpenNewRun();
                }}
                title="Open New Run Studio to launch a sandbox or generate an experiment brief (Shift+N)"
              >
                <span aria-hidden="true">+</span> New Run
              </button>
            )}
            <button
              type="button"
              class="rf-findings-btn"
              onClick={() => {
                onClose();
                onOpenFindings();
              }}
              title="Open Empirical Findings paper & figures (F)"
            >
              Findings (F) →
            </button>
            <button type="button" class="rf-close" onClick={onClose} aria-label="Close Simulation Archive">
              ×
            </button>
          </div>
        </header>

        {/* ── Top-Level shadcn Underline Tabs: Featured | All worlds | Live | Community | Compare ── */}
        <div class="rf-tabs-bar">
          <TabsList label="Branch atlas views" className="rf-tabs-list">
            <TabsTrigger
              active={activeTab === "featured"}
              count={1 + gapStories.length}
              onClick={() => setActiveTab("featured")}
            >
              Featured
            </TabsTrigger>
            <TabsTrigger
              active={activeTab === "all"}
              count={visible.length}
              onClick={() => {
                setActiveTab("all");
                if (query.liveOnly || query.tag === "community") {
                  patch({ liveOnly: false, tag: query.tag === "community" ? "all" : query.tag });
                }
              }}
            >
              All worlds
            </TabsTrigger>
            <TabsTrigger
              active={activeTab === "live"}
              count={liveTotalCount}
              className={liveTotalCount === 0 ? "is-muted-tab" : undefined}
              onClick={() => setActiveTab("live")}
            >
              Live
            </TabsTrigger>
            <TabsTrigger
              active={activeTab === "community"}
              count={counts.communityCities}
              className={counts.communityCities === 0 ? "is-muted-tab" : undefined}
              onClick={() => {
                setActiveTab("community");
                patch({ tag: "community", lab: "all", liveOnly: false });
              }}
            >
              Community
            </TabsTrigger>
            <TabsTrigger
              active={activeTab === "compare"}
              count={compareIds.length}
              onClick={() => setActiveTab("compare")}
            >
              Compare
            </TabsTrigger>
          </TabsList>
        </div>

        {/* ── Single Ultra-Compact Unnumbered Toolbar (All worlds tab ONLY) ── */}
        {(activeTab === "all" || activeTab === "community") && (() => {
          const refineActiveCount =
            (query.agents !== "all" ? 1 : 0) +
            (query.seed !== "all" ? 1 : 0) +
            (query.tag !== "all" && query.tag !== "community" ? 1 : 0) +
            (!query.hideSmoke && counts.smoke > 0 ? 1 : 0);
          return (
            <section class="rf-toolbar-zone" aria-label="Filter and sort simulations">
              <div class="rf-toolbar-bar">
                <div class="rf-chip-row rf-lab-row" role="group" aria-label="Filter by AI Lab">
                  <button
                    type="button"
                    class={`rf-lab-pill${query.lab === "all" && query.tag !== "community" ? " is-on" : ""}`}
                    aria-pressed={query.lab === "all" && query.tag !== "community"}
                    onClick={() => patch({ lab: "all", liveOnly: false, tag: query.tag === "community" ? "all" : query.tag })}
                  >
                    <span>All Labs</span>
                    <em>{facets.labAll}</em>
                  </button>
                  <button
                    type="button"
                    class={`rf-lab-pill is-community-pill${query.tag === "community" ? " is-on" : ""}${counts.communityCities === 0 ? " is-empty" : ""}`}
                    aria-pressed={query.tag === "community"}
                    onClick={() => patch({ tag: query.tag === "community" ? "all" : "community", lab: "all" })}
                    title="Filter verified Open Eridu community skyscraper cities"
                  >
                    <span>Open Eridu</span>
                    <em>{facets.tag.get("community") ?? counts.communityCities}</em>
                  </button>
                  {universe.labs.map((lab) => {
                    const cnt = facets.lab.get(lab.id) ?? 0;
                    const on = query.lab === lab.id;
                    return (
                      <button
                        type="button"
                        key={lab.id}
                        class={`rf-lab-pill${on ? " is-on" : ""}${cnt === 0 ? " is-empty" : ""}`}
                        aria-pressed={on}
                        onClick={() => patch({ lab: on ? "all" : lab.id, tag: query.tag === "community" ? "all" : query.tag })}
                      >
                        <LabLogo src={lab.logo} labId={lab.id} labName={lab.label} size="xs" decorative />
                        <span>{lab.label}</span>
                        <em>{cnt}</em>
                      </button>
                    );
                  })}
                </div>

                <div class="rf-toolbar-controls">
                  <button
                    type="button"
                    class={`rf-refine-btn${refineOpen || refineActiveCount > 0 ? " is-on" : ""}`}
                    aria-expanded={refineOpen}
                    onClick={() => setRefineOpen((v) => !v)}
                  >
                    <span>Refine</span>
                    {refineActiveCount > 0 && <em>{refineActiveCount}</em>}
                    <ChevronDownIcon open={refineOpen} />
                  </button>

                  <label class="rf-sort-select-wrap" title="Sort simulations">
                    <span class="rf-sort-lbl">Sort</span>
                    <select
                      class="rf-sort-select"
                      aria-label="Sort simulations"
                      value={query.sort}
                      onChange={(e) => patch({ sort: (e.currentTarget as HTMLSelectElement).value as FunnelSort })}
                    >
                      {FUNNEL_SORTS.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <div class="rf-seg rf-view-seg" role="group" aria-label="Result layout">
                    <button type="button" aria-pressed={view === "cards"} onClick={() => setView("cards")} title="Listing cards">
                      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" class="rf-ico">
                        <rect x="1.5" y="1.5" width="5.5" height="5.5" rx="1" fill="currentColor" />
                        <rect x="9" y="1.5" width="5.5" height="5.5" rx="1" fill="currentColor" />
                        <rect x="1.5" y="9" width="5.5" height="5.5" rx="1" fill="currentColor" />
                        <rect x="9" y="9" width="5.5" height="5.5" rx="1" fill="currentColor" />
                      </svg>
                      <span>Cards</span>
                    </button>
                    <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")} title="Compact list">
                      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" class="rf-ico">
                        <path d="M2 3.5h12M2 8h12M2 12.5h12" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
                      </svg>
                      <span>Compact List</span>
                    </button>
                  </div>
                </div>
              </div>

              {refineOpen && (
                <div class="rf-refine-drawer">
                  <div class="rf-facet-grid">
                    <div class="rf-facet">
                      <span class="rf-facet-lbl">Agents</span>
                      <div class="rf-chip-row" role="group" aria-label="Filter by agent count">
                        <button type="button" class={`rf-chip${query.agents === "all" ? " is-on" : ""}`} aria-pressed={query.agents === "all"} onClick={() => patch({ agents: "all" })}>
                          All N <em>{facets.agentsAll}</em>
                        </button>
                        {universe.scales.map((n) => {
                          const cnt = facets.agents.get(n) ?? 0;
                          const on = query.agents === n;
                          return (
                            <button
                              type="button"
                              key={n}
                              class={`rf-chip${on ? " is-on" : ""}${cnt === 0 ? " is-empty" : ""}`}
                              aria-pressed={on}
                              aria-label={`${n} ${n === 1 ? "agent" : "agents"} (${cnt} runs)`}
                              onClick={() => patch({ agents: on ? "all" : n })}
                            >
                              {n} <em>{cnt}</em>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    {universe.seeds.length > 0 && (
                      <div class="rf-facet">
                        <span class="rf-facet-lbl">Seed</span>
                        <div class="rf-chip-row" role="group" aria-label="Filter by seed">
                          <button type="button" class={`rf-chip${query.seed === "all" ? " is-on" : ""}`} aria-pressed={query.seed === "all"} onClick={() => patch({ seed: "all" })}>
                            All Seeds <em>{facets.seedAll}</em>
                          </button>
                          {universe.seeds.map((s) => {
                            const cnt = facets.seed.get(s) ?? 0;
                            const on = query.seed === s;
                            return (
                              <button
                                type="button"
                                key={s}
                                class={`rf-chip${on ? " is-on" : ""}${cnt === 0 ? " is-empty" : ""}`}
                                aria-pressed={on}
                                onClick={() => patch({ seed: on ? "all" : s })}
                              >
                                #{s} <em>{cnt}</em>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <div class="rf-facet">
                      <span class="rf-facet-lbl">Scenario</span>
                      <div class="rf-chip-row" role="group" aria-label="Filter by scenario">
                        <button type="button" class={`rf-chip${query.tag === "all" ? " is-on" : ""}`} aria-pressed={query.tag === "all"} onClick={() => patch({ tag: "all" })}>
                          All <em>{facets.tagAll}</em>
                        </button>
                        {universe.tags.map((t) => {
                          const cnt = facets.tag.get(t) ?? 0;
                          const on = query.tag === t;
                          return (
                            <button
                              type="button"
                              key={t}
                              class={`rf-chip tag-${t}${on ? " is-on" : ""}${cnt === 0 ? " is-empty" : ""}`}
                              aria-pressed={on}
                              onClick={() => patch({ tag: on ? "all" : t })}
                            >
                              {funnelTagLabel(t)} <em>{cnt}</em>
                            </button>
                          );
                        })}
                        <label class="rf-smoke-toggle" title={`${counts.smoke} short smoke tests in the catalog`}>
                          <input
                            type="checkbox"
                            checked={query.hideSmoke}
                            onChange={(e) => patch({ hideSmoke: (e.currentTarget as HTMLInputElement).checked })}
                          />
                          <span>Hide Smoke Tests ({counts.smoke})</span>
                        </label>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeChips.length > 0 && (
                <div class="rf-active-chips" aria-label="Active filters">
                  <FunnelIcon />
                  {activeChips.map((c) => (
                    <button
                      type="button"
                      key={c.key}
                      class="rf-active-chip"
                      onClick={c.clear}
                      aria-label={`Remove filter ${c.label}`}
                    >
                      {c.label}
                      <span aria-hidden="true">×</span>
                    </button>
                  ))}
                  <button type="button" class="rf-reset" onClick={() => resetFunnel(false)}>
                    Reset
                  </button>
                </div>
              )}
            </section>
          );
        })()}

        {/* ── Persistent catalog error banner ── */}
        {catalogError && (
          <div class="rf-catalog-error" role="alert">
            <div>
              <b>Catalog unavailable</b>
              <span>{catalogError}</span>
            </div>
            {onRetryCatalog && (
              <button type="button" class="rf-retry-btn is-strong" onClick={onRetryCatalog}>
                Retry Catalog
              </button>
            )}
          </div>
        )}

        {/* ── Tab Body: All Runs | Featured & Showcase | Live Now ── */}
        {activeTab === "featured" ? (
          <div class="rf-body rf-featured-body">
            <section class="rf-classic-showcase" aria-label="Classic ERiDU Handcrafted L1–L10 Showcase">
              <div class={`rf-classic-banner${activeSourceId === CLASSIC_MAXED_CITY_ID || activeSourceId.startsWith("synthetic:max-") ? " is-active" : ""}`}>
                <span class="rf-classic-ribbon" aria-hidden="true" />
                <span class="rf-classic-ico" aria-hidden="true">
                  <ClassicTempleIcon size={20} />
                </span>
                <div class="rf-classic-copy">
                  <div class="rf-classic-top-row">
                    <span class="rf-maxed-eyebrow">Classic ERiDU Showcase</span>
                    <span class="rf-classic-pill">Handcrafted L1–L10</span>
                  </div>
                  <h3>{CLASSIC_MAXED_CITY_NAME} · Handcrafted L1–L10 Evolution</h3>
                  <p>
                    All 12 Classic ERiDU building roles crafted across 10 levels · Sovereign Citadel L1–L10 · 4 Road Levels · L1–L10 Carts &amp; Steam-Trams · Scrub Day 1 → Day 100
                  </p>
                </div>
                <div class="rf-classic-actions">
                  <span class="rf-maxed-kbd">Alt+1</span>
                  <button
                    type="button"
                    class={`rf-classic-cta${activeSourceId === CLASSIC_MAXED_CITY_ID || activeSourceId.startsWith("synthetic:max-") ? " is-active" : ""}`}
                    onClick={launchClassicMetropolis}
                    data-maxed-city={CLASSIC_MAXED_CITY_ID}
                    aria-current={activeSourceId === CLASSIC_MAXED_CITY_ID || activeSourceId.startsWith("synthetic:max-") ? "true" : undefined}
                  >
                    {activeSourceId === CLASSIC_MAXED_CITY_ID || activeSourceId.startsWith("synthetic:max-")
                      ? "Active ✓"
                      : "Open L10 Metropolis →"}
                  </button>
                </div>
              </div>
            </section>

            {gapStories.length > 0 && (
              <section class="rf-stories-strip" aria-label="Curated Strategic Gap Stories">
                <div class="rf-stories-head">
                  <span class="rf-stories-eyebrow">Strategic Gap Stories</span>
                  <small>1-click empirical jump · live recorded runs</small>
                </div>
                <div class="rf-stories-grid">
                  {gapStories.map((story) => (
                    <button
                      key={story.id}
                      type="button"
                      class={`rf-story-card accent-${story.accent}${activeSourceId === story.run.id ? " is-active" : ""}`}
                      onClick={() => launchStory(story)}
                      data-gap-story={story.id}
                      title={`${story.title} — ${story.caption}`}
                    >
                      <div class="rf-story-top">
                        <span class="rf-story-eyebrow">{story.eyebrow}</span>
                        <span class="rf-story-metric">{story.metric}</span>
                      </div>
                      <strong class="rf-story-title">{story.title}</strong>
                      <span class="rf-story-foot">
                        <small>{story.caption}</small>
                        <em aria-hidden="true">→</em>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}
          </div>
        ) : activeTab === "live" ? (
          <div class="rf-body rf-live-body">
            {liveRows.length === 0 ? (
              <div class="rf-empty">
                <p>No live simulations are streaming on disk right now.</p>
                {onOpenNewRun && (
                  <button
                    type="button"
                    class="rf-new-run-btn"
                    onClick={() => {
                      onClose();
                      onOpenNewRun();
                    }}
                  >
                    + Start a Live Run
                  </button>
                )}
              </div>
            ) : (
              <>
                <section class="rf-live-strip" aria-label="Live simulations running now">
                  <span class="rf-live-strip-eyebrow">
                    <i class="rf-live-mark" aria-hidden="true" />
                    Live Now ({liveTotalCount})
                  </span>
                  <div class="rf-live-strip-items">
                    {liveRows
                      .filter((row) => !needle || row.hay.includes(needle))
                      .slice(0, 3)
                      .map((row) => {
                        const sb = resolveSandboxIdentity(row.run);
                        const shortTitle = sb ? sb.modelShort : row.run.modelShort;
                        return (
                          <button
                            key={row.run.id}
                            type="button"
                            class={`rf-live-item${row.run.id === activeSourceId ? " is-active" : ""}`}
                            onClick={() => select(row.run)}
                            data-watch-live={row.run.name}
                            title={`Watch ${sb ? sb.modelName : row.run.modelName} (${row.run.name}) streaming live at Day ${row.live.committed}/${row.live.target}`}
                          >
                            <span class="rf-live-item-main">
                              <b>{shortTitle}</b>
                              <small>
                                {row.run.agents != null ? `N=${row.run.agents} · ` : ""}D{row.live.committed}/{row.live.target}
                              </small>
                            </span>
                            <span class="rf-live-item-cta">
                              {row.run.id === activeSourceId ? "Live ✓" : "Watch →"}
                            </span>
                          </button>
                        );
                      })}
                  </div>
                </section>
                <div class="rf-grid">
                  {liveRows
                    .filter((row) => !needle || row.hay.includes(needle))
                    .map((row) => {
                      const slotIdx = compareIds.indexOf(row.run.id);
                      const compareSlot: "A" | "B" | null = slotIdx === 0 ? "A" : slotIdx === 1 ? "B" : null;
                      return (
                        <RunListingCard
                          key={row.run.id}
                          row={row}
                          isActive={row.run.id === activeSourceId}
                          compareSlot={compareSlot}
                          barPct={logBarPct(row.run.finalScore, gMin, gMax)}
                          copied={copiedId === row.run.id}
                          onSelect={select}
                          onToggleCompare={toggleCompare}
                          onCopy={copyRunLink}
                        />
                      );
                    })}
                </div>
              </>
            )}
          </div>
        ) : activeTab === "compare" ? (
          <div class="rf-body rf-compare-tab-body">
            {!compareA ? (
              <div class="rf-empty">
                <p>Select up to two worlds using <b>+ vs</b> from All worlds to compare them side by side.</p>
                <button type="button" class="rf-reset" onClick={() => setActiveTab("all")}>
                  Browse All worlds
                </button>
              </div>
            ) : (
              <div class="rf-compare-stage">
                <div class="rf-compare-cards">
                  {[compareA, compareB].map((entry, idx) => {
                    if (!entry) {
                      return (
                        <div key="empty-b" class="rf-compare-slot-empty">
                          <span class="rf-showdown-eyebrow">World B</span>
                          <p>Pick a second world from All worlds to compare trajectories and launch split view.</p>
                          <button type="button" class="rf-reset" onClick={() => setActiveTab("all")}>
                            Choose second world →
                          </button>
                        </div>
                      );
                    }
                    const slotLabel = idx === 0 ? "World A" : "World B";
                    return (
                      <div key={entry.run.id} class="rf-compare-slot-pane">
                        <span class="rf-showdown-eyebrow">{slotLabel}</span>
                        <h3 class="rf-pano-title">{deriveEditorialTitle(entry)}</h3>
                        <p class="rf-pano-outcome">{deriveOutcomeSentence(entry)}</p>
                        <TrajectorySparkline row={entry} />
                        <div class="rf-pano-actions">
                          <button type="button" class="rf-cta" onClick={() => select(entry.run)}>
                            Enter World →
                          </button>
                          <button
                            type="button"
                            class="rf-copy-btn"
                            onClick={(e) => toggleCompare(e, entry.run.id)}
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {compareA && compareB && (
                  <div class="rf-compare-tab-footer">
                    <button type="button" class="rf-compare-swap" onClick={swapCompare}>
                      ⇄ Swap
                    </button>
                    <button type="button" class="rf-compare-launch" onClick={launchCompare}>
                      Launch A vs B in 3D →
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
        <div class={`rf-body rf-atlas-body view-${view}`}>
          {visible.length === 0 ? (
            <div class="rf-empty">
              <FunnelIcon />
              <p>No worlds match the active filter.</p>
              <button type="button" class="rf-reset" onClick={() => resetFunnel(true)}>
                Reset filters
              </button>
            </div>
          ) : view === "cards" ? (
            <div class="rf-grid">
              {visible.map((row, idx) => {
                const slotIdx = compareIds.indexOf(row.run.id);
                const compareSlot: "A" | "B" | null = slotIdx === 0 ? "A" : slotIdx === 1 ? "B" : null;
                return (
                  <RunListingCard
                    key={row.run.id}
                    row={row}
                    isActive={row.run.id === activeSourceId}
                    isKbFocused={idx === kbIndex}
                    compareSlot={compareSlot}
                    barPct={logBarPct(row.run.finalScore, gMin, gMax)}
                    copied={copiedId === row.run.id}
                    onSelect={select}
                    onPreview={previewRun}
                    onToggleCompare={toggleCompare}
                    onCopy={copyRunLink}
                  />
                );
              })}
            </div>
          ) : (
            <div class="rf-atlas-split">
              <aside class="rf-atlas-list" aria-label="Timelines">
                <div class="rf-atlas-list-head">
                  <span>Timelines</span>
                  <small>↑/↓ preview · [ ] flip · Enter launch</small>
                </div>
                <div class="rf-atlas-list-scroll" role="listbox" aria-label="Available timelines">
                  {visible.map((row, idx) => {
                    const r = row.run;
                    const isSelected = selectedRow?.run.id === r.id;
                    const isActive = r.id === activeSourceId;
                    const sb = resolveSandboxIdentity(r);
                    const modelLabel = sb ? sb.modelShort : r.modelShort || r.modelName;
                    const editorial = deriveEditorialTitle(row);
                    return (
                      <button
                        key={r.id}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        data-archive-run={r.name}
                        class={`rf-atlas-row${isSelected ? " is-selected" : ""}${isActive ? " is-active" : ""}${idx === kbIndex ? " is-kb-focused" : ""}${r.isSmoke ? " is-smoke" : ""}`}
                        style={`--lab-color:${r.labColor}`}
                        onClick={() => {
                          setSelectedId(r.id);
                          setKbIndex(idx);
                          previewRun(r.id);
                        }}
                        onDblClick={() => select(r)}
                        onMouseEnter={() => {
                          setSelectedId(r.id);
                          previewRun(r.id);
                        }}
                      >
                        <span class="rf-atlas-row-bar" aria-hidden="true" />
                        <div class="rf-atlas-row-main">
                          <div class="rf-atlas-row-top">
                            <span class="rf-atlas-row-title">{editorial}</span>
                            {isActive && <span class="rf-atlas-row-tag is-active">Active</span>}
                            {!isActive && row.live.isLive && <span class="rf-atlas-row-tag is-live">Live</span>}
                            {!isActive && !row.live.isLive && r.afterlifeStallVerified && (
                              <span class="rf-atlas-row-tag is-stalled">Stalled</span>
                            )}
                          </div>
                          <div class="rf-atlas-row-meta">
                            <span>
                              {modelLabel} · {r.agents ?? "?"} {r.agents === 1 ? "agent" : "agents"}
                            </span>
                            <b>{r.finalScore > 0 ? fmtStat(r.finalScore) : "—"}</b>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </aside>

              <section class="rf-atlas-pano" aria-label="Selected world panorama">
                {selectedRow ? (() => {
                  const r = selectedRow.run;
                  const d = selectedRow.disp;
                  const isActive = r.id === activeSourceId;
                  const slotIdx = compareIds.indexOf(r.id);
                  const compareSlot: "A" | "B" | null = slotIdx === 0 ? "A" : slotIdx === 1 ? "B" : null;
                  const sb = resolveSandboxIdentity(r);
                  const editorial = deriveEditorialTitle(selectedRow);
                  const barPct = logBarPct(r.finalScore, gMin, gMax);
                  const scoreDay = r.days && r.days > 0 ? r.days : 100;
                  const machineDay = d.hasContinuation && !d.loadFailed && d.lastDay != null ? d.lastDay : d.targetDay;
                  const mult =
                    selectedRow.machineScore != null && !d.catalogMismatch && r.finalScore > 0
                      ? selectedRow.machineScore / r.finalScore
                      : null;
                  return (
                    <div class="rf-pano-inner" style={`--lab-color:${r.labColor}`}>
                      <WorldPanoramaIllustration row={selectedRow} barPct={barPct} />

                      <div class="rf-pano-header">
                        <div class="rf-pano-title-block">
                          <div class="rf-pano-eyebrow">
                            <LabLogo src={r.labLogo} labId={r.labId} labName={sb?.labName ?? r.labName} size="xs" decorative />
                            <span>{sb ? sb.labName : r.labName}</span>
                            {r.modelName && r.modelName !== editorial && (
                              <span class="rf-pano-model">· {r.modelName}</span>
                            )}
                          </div>
                          <h3 class="rf-pano-title">{editorial}</h3>
                        </div>
                        <RunBadges row={selectedRow} isActive={isActive} />
                      </div>

                      <p class="rf-pano-outcome">{deriveOutcomeSentence(selectedRow)}</p>

                      <TrajectorySparkline row={selectedRow} />

                      <div class="rf-pano-metrics">
                        <div class="rf-pano-metric">
                          <small>Day {scoreDay} Score</small>
                          <b>{r.finalScore > 0 ? fmtStat(r.finalScore) : "—"}</b>
                        </div>
                        <div class="rf-pano-metric">
                          <small>Per Agent</small>
                          <b>{selectedRow.perAgent > 0 ? fmtStat(selectedRow.perAgent) : "—"}</b>
                        </div>
                        <div class="rf-pano-metric">
                          <small>Day {machineDay} Era</small>
                          <b>
                            {d.scoreText || "—"}
                            {mult != null && (
                              <em>{mult >= 10 ? ` · ${Math.round(mult)}×` : ` · ${mult.toFixed(1)}×`}</em>
                            )}
                          </b>
                        </div>
                        <div class="rf-pano-metric">
                          <small>Population</small>
                          <b>{r.agents ?? "—"} citizens</b>
                        </div>
                      </div>

                      <div class="rf-pano-actions">
                        <button
                          type="button"
                          class="rf-pano-enter"
                          onClick={() => select(r)}
                          aria-label={`Enter world for ${r.modelName} (${r.name})`}
                        >
                          {isActive ? "Currently Exploring" : "Enter World →"}
                        </button>
                        <button
                          type="button"
                          class={`rf-compare-btn${compareSlot ? ` is-picked slot-${compareSlot.toLowerCase()}` : ""}`}
                          aria-pressed={compareSlot !== null}
                          onClick={(e) => toggleCompare(e, r.id)}
                          data-compare-toggle={r.name}
                        >
                          {compareSlot ? `✓ Compare ${compareSlot}` : "+ Compare"}
                        </button>
                        <button
                          type="button"
                          class={`rf-copy-btn${copiedId === r.id ? " is-copied" : ""}`}
                          onClick={(e) => {
                            void copyRunLink(e, r);
                          }}
                        >
                          {copiedId === r.id ? "Copied!" : "Copy Link"}
                        </button>
                      </div>

                      <details class="rf-pano-details">
                        <summary>Technical metadata &amp; replay provenance</summary>
                        <dl class="rf-pano-dl">
                          <div><dt>Run ID</dt><dd><code>{r.name}</code></dd></div>
                          <div><dt>Seed</dt><dd>{selectedRow.seed ? `#${selectedRow.seed}` : "Unseeded / benchmark"}</dd></div>
                          <div><dt>Scenario</dt><dd>{funnelTagLabel(selectedRow.tag)}</dd></div>
                          <div><dt>Regime</dt><dd>{d.badgeLabel}</dd></div>
                          <div>
                            <dt>Replay</dt>
                            <dd>
                              {isCorpusOnlyRun(r)
                                ? "Metrics archived (local runs/ required for 3D replay)"
                                : "Full 3D replay available"}
                            </dd>
                          </div>
                        </dl>
                      </details>
                    </div>
                  );
                })() : null}
              </section>
            </div>
          )}
        </div>
        )}

        {/* ── C7-RF-1: Sticky Head-to-Head Compare A vs B Tray ── */}
        {compareA && (() => {
          const nameA = resolveSandboxIdentity(compareA.run)?.modelShort ?? compareA.run.modelShort;
          const nameB = compareB ? (resolveSandboxIdentity(compareB.run)?.modelShort ?? compareB.run.modelShort) : "";
          const d100Gap = compareB
            ? formatHeadToHeadGap(compareA.run.finalScore, compareB.run.finalScore, nameA, nameB, "D100")
            : null;
          const d400Gap = compareB
            ? formatHeadToHeadGap(compareA.machineScore, compareB.machineScore, nameA, nameB, "D400")
            : null;
          return (
            <section class="rf-compare-tray" aria-label="Head-to-head run comparison">
              <div class="rf-compare-slots">
                <span class="rf-compare-eyebrow">Compare</span>
                <span class="rf-compare-chip slot-a" style={`--lab-color:${compareA.run.labColor}`}>
                  <i class="rf-compare-slot-tag" aria-hidden="true">A</i>
                  <i class="rf-lab-dot" aria-hidden="true" />
                  <b>{nameA}</b>
                  <small>
                    {compareA.run.agents != null ? `N=${compareA.run.agents} · ` : ""}
                    {compareA.run.finalScore > 0 ? fmtStat(compareA.run.finalScore) : "—"}
                  </small>
                  <button
                    type="button"
                    class="rf-compare-rm"
                    onClick={(e) => toggleCompare(e, compareA.run.id)}
                    aria-label={`Remove ${nameA} from Compare`}
                  >
                    ×
                  </button>
                </span>
                {compareB ? (
                  <button
                    type="button"
                    class="rf-compare-swap"
                    onClick={swapCompare}
                    title="Swap primary 3D city (A) and rival overlay (B)"
                    aria-label="Swap Compare A and B"
                  >
                    ⇄
                  </button>
                ) : (
                  <span class="rf-compare-vs" aria-hidden="true">vs</span>
                )}
                {compareB ? (
                  <span class="rf-compare-chip slot-b" style={`--lab-color:${compareB.run.labColor}`}>
                    <i class="rf-compare-slot-tag" aria-hidden="true">B</i>
                    <i class="rf-lab-dot" aria-hidden="true" />
                    <b>{nameB}</b>
                    <small>
                      {compareB.run.agents != null ? `N=${compareB.run.agents} · ` : ""}
                      {compareB.run.finalScore > 0 ? fmtStat(compareB.run.finalScore) : "—"}
                    </small>
                    <button
                      type="button"
                      class="rf-compare-rm"
                      onClick={(e) => toggleCompare(e, compareB.run.id)}
                      aria-label={`Remove ${nameB} from Compare`}
                    >
                      ×
                    </button>
                  </span>
                ) : (
                  <span class="rf-compare-placeholder">Pick a 2nd run (+ vs) to compare…</span>
                )}
                {(d100Gap || d400Gap) && (
                  <span class="rf-compare-gaps">
                    {d100Gap && <span class="rf-compare-gap-pill">{d100Gap}</span>}
                    {d400Gap && <span class="rf-compare-gap-pill is-d400">{d400Gap}</span>}
                  </span>
                )}
              </div>
              <div class="rf-compare-actions">
                <button type="button" class="rf-compare-clear" onClick={clearCompare}>
                  Clear
                </button>
                <button
                  type="button"
                  class="rf-compare-launch"
                  disabled={!compareB}
                  data-compare-launch="true"
                  onClick={launchCompare}
                >
                  Launch A vs B in 3D + Production →
                </button>
              </div>
            </section>
          );
        })()}

        {/* ── Open Eridu Coupled-App Quick-Guide Bar (C6-EX-2) ── */}
        <div class={`rf-submit-bar${submitGuideOpen ? " is-open" : ""}`}>
          <div class="rf-submit-summary">
            <span class="rf-submit-kicker">Open Eridu</span>
            <span class="rf-submit-copy">
              Launch an instant bot sandbox or frontier-model swarm, author Classic ERiDU landmarks or policies, and publish a verified permalink via GitHub PR.
            </span>
            <button
              type="button"
              class={`rf-submit-toggle${submitGuideOpen ? " is-on" : ""}`}
              aria-expanded={submitGuideOpen}
              onClick={() => setSubmitGuideOpen((v) => !v)}
            >
              <span>Submit Your City (PR)</span>
              <ChevronDownIcon open={submitGuideOpen} />
            </button>
          </div>
          {submitGuideOpen && (
            <div class="rf-submit-guide">
              <ol class="rf-submit-steps">
                <li>
                  <b>1. Generate</b>
                  <code>python -m openeridu.cli run --slug my-city --days 160 --agents 12 --mode reference</code>
                </li>
                <li>
                  <b>2. Verify</b>
                  <code>python tools/verify_submission.py submissions/my-city</code>
                </li>
                <li>
                  <b>3. Commit &amp; Open PR</b>
                  <code>git checkout -b city/my-city &amp;&amp; git add submissions/my-city &amp;&amp; git commit -m "Add my-city" &amp;&amp; gh pr create</code>
                </li>
              </ol>
              <div class="rf-submit-actions">
                <button
                  type="button"
                  class={`rf-copy-btn${copiedCmd ? " is-copied" : ""}`}
                  onClick={async () => {
                    const cmd = [
                      "python -m openeridu.cli run --slug my-city --days 160 --agents 12 --mode reference",
                      "python tools/verify_submission.py submissions/my-city",
                      'git checkout -b city/my-city && git add submissions/my-city && git commit -m "Add my-city" && gh pr create',
                    ].join(" && ");
                    try {
                      await navigator.clipboard.writeText(cmd);
                      setCopiedCmd(true);
                      window.setTimeout(() => setCopiedCmd(false), 1600);
                    } catch {
                      /* clipboard unavailable */
                    }
                  }}
                >
                  {copiedCmd ? "Commands Copied!" : "Copy CLI Commands"}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function formatModSpecsSummary(
  customMods?: readonly string[],
  modSpecs?: Record<string, { growthFactor?: number; towerValueFactor?: number; act2UpkeepFactor?: number; summary?: string }>,
): string {
  if (modSpecs && Object.keys(modSpecs).length > 0) {
    return Object.entries(modSpecs)
      .map(([id, spec]) => {
        if (spec?.summary) return `${id}: ${spec.summary}`;
        const parts: string[] = [];
        if (typeof spec?.growthFactor === "number" && spec.growthFactor !== 1) parts.push(`growth ×${spec.growthFactor.toFixed(2)}`);
        if (typeof spec?.towerValueFactor === "number" && spec.towerValueFactor !== 1) parts.push(`landmark ×${spec.towerValueFactor.toFixed(2)}`);
        if (typeof spec?.act2UpkeepFactor === "number" && spec.act2UpkeepFactor !== 1) parts.push(`Act II upkeep ×${spec.act2UpkeepFactor.toFixed(2)}`);
        return parts.length > 0 ? `${id} (${parts.join(", ")})` : id;
      })
      .join(" · ");
  }
  return customMods?.length ? customMods.join(", ") : "";
}

function RunBadges({ row, isActive }: { row: FunnelRow; isActive: boolean }) {
  const r = row.run;
  const rExt = r as EnrichedRunOption & {
    modSpecs?: Record<string, { growthFactor?: number; towerValueFactor?: number; act2UpkeepFactor?: number; summary?: string }>;
  };
  const isComm = Boolean(r.isCommunityCity || r.id.startsWith("cities/"));
  const showTag = !isComm && row.tag !== "castle" && row.tag !== "smoke";
  const modDetail = formatModSpecsSummary(r.customMods, rExt.modSpecs);
  return (
    <span class="rf-badges">
      {row.live.isLive && (
        <span
          class="rf-badge is-live"
          data-live-badge="true"
          title={`Streaming live on disk · Day ${row.live.committed} of ${row.live.target} committed`}
        >
          <i class="rf-live-mark" aria-hidden="true" />
          LIVE · D{row.live.committed}/{row.live.target}
        </span>
      )}
      {isActive && <span class="rf-badge is-active">ACTIVE</span>}
      {isComm && (
        r.verifiedStatus === "self_reported" ? (
          <span
            class="rf-badge is-self-reported"
            data-verified-badge="self_reported"
            title="Integrity & ArchCode recompiled; live LLM run not replayed"
          >
            ◇ Self-Reported (LLM)
          </span>
        ) : r.verifiedStatus === "verified_custom_mod" ? (
          <span
            class="rf-badge is-mod"
            data-verified-badge="custom_mod"
            title={modDetail ? `Replayed with declared custom mods & rules hash — ${modDetail}` : "Replayed with declared mods & rules hash"}
          >
            ✓ Verified Custom Mod
          </span>
        ) : (
          <span
            class="rf-badge is-verified"
            data-verified-badge="vanilla"
            title="Full deterministic replay verified against vanilla Open Eridu physics, compute conservation & SHA-256 checksums"
          >
            ✓ Verified Vanilla
          </span>
        )
      )}
      {isCorpusOnlyRun(r) && (
        <span
          class="rf-badge is-corpus"
          data-corpus-badge="true"
          title="Benchmark metrics hydrated from tracked docs/eridu-v11-corpus.json (download local runs/ for 3D replay)"
        >
          Corpus
        </span>
      )}
      {r.isSmoke && <span class="rf-badge is-smoke">Smoke</span>}
      {showTag && <span class={`rf-badge is-tag tag-${row.tag}`}>{funnelTagLabel(row.tag)}</span>}
    </span>
  );
}

function RunListingCard({
  row,
  isActive,
  isKbFocused = false,
  compareSlot,
  barPct,
  copied,
  onSelect,
  onPreview,
  onToggleCompare,
  onCopy,
}: {
  row: FunnelRow;
  isActive: boolean;
  isKbFocused?: boolean;
  compareSlot: "A" | "B" | null;
  barPct: number;
  copied: boolean;
  onSelect: (run: EnrichedRunOption) => void;
  onPreview?: (runId: string | null) => void;
  onToggleCompare: (e: Event, runId: string) => void;
  onCopy: (e: Event, run: EnrichedRunOption) => Promise<void>;
}) {
  const r = row.run;
  const d = row.disp;
  const isRefRun = isReferenceSwarmRun(r);
  const extRun = r as EnrichedRunOption & { totalTowers?: number; adoptionRate?: number };
  const totalTowers = extRun.totalTowers;
  const adoptionPct =
    typeof extRun.adoptionRate === "number" && Number.isFinite(extRun.adoptionRate)
      ? Math.round(extRun.adoptionRate * 100)
      : totalTowers != null && r.uniqueBlueprints != null && totalTowers > 0 && totalTowers >= r.uniqueBlueprints
        ? Math.round(((totalTowers - r.uniqueBlueprints) / totalTowers) * 100)
        : null;
  const mult =
    row.machineScore != null && !d.catalogMismatch && r.finalScore > 0 ? row.machineScore / r.finalScore : null;
  const machineDay = d.hasContinuation && !d.loadFailed && d.lastDay != null ? d.lastDay : d.targetDay;
  const machineNote = d.loadFailed
    ? d.unavailableKind === "missing"
      ? "Continuation missing (HTTP 404)"
      : "Continuation unavailable (load failed)"
    : !d.hasContinuation
      ? "No machine continuation recorded"
      : !d.isValid
        ? "Continuation invalid · score withheld"
        : d.catalogMismatch
          ? "Catalog mismatch · validated value shown"
          : isRefRun
            ? "Scripted Policy Engine · code alone"
            : "Running on code alone · written programs only";

  const isComm = Boolean(r.isCommunityCity || r.id.startsWith("cities/"));
  const sandboxId = resolveSandboxIdentity(r);
  const cardModelTitle = sandboxId ? sandboxId.modelName : isComm ? r.displayTitle || r.modelName : r.modelName;
  const cardLabEyebrow = sandboxId
    ? sandboxId.labName
    : isComm
      ? `${r.submissionAuthor ?? "Community"} · ${isRefRun ? "Reference" : "LLM"}`
      : r.labName;
  const scoreDay = r.days && r.days > 0 ? r.days : 100;

  return (
    <article
      data-archive-run={r.name}
      data-community-city={isComm ? (r.communitySlug ?? r.name) : undefined}
      data-live-run={row.live.isLive ? "true" : undefined}
      class={`rf-card${isActive ? " is-active" : ""}${isKbFocused ? " is-kb-focused" : ""}${compareSlot ? ` is-compare-picked slot-${compareSlot.toLowerCase()}` : ""}${row.live.isLive ? " is-live" : ""}${r.isSmoke ? " is-smoke" : ""}${isComm ? " is-community" : ""}`}
      style={`--lab-color:${r.labColor}`}
      aria-label={`${cardModelTitle} · ${r.name}`}
      aria-current={isActive ? "true" : undefined}
      onClick={() => onSelect(r)}
      onMouseEnter={() => onPreview?.(r.id)}
      onMouseLeave={() => onPreview?.(null)}
      onFocus={() => onPreview?.(r.id)}
    >
      <span class="rf-card-ribbon" aria-hidden="true" />
      <header class="rf-card-head">
        <LabLogo src={r.labLogo} labId={r.labId} labName={cardLabEyebrow} size="lg" />
        <div class="rf-card-titles">
          <span class="rf-card-eyebrow">{cardLabEyebrow}</span>
          <h3 class="rf-card-model">
            <button
              type="button"
              class="rf-card-model-btn"
              aria-label={`Load ${cardModelTitle} (${r.name})`}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(r);
              }}
            >
              {cardModelTitle}
            </button>
          </h3>
          {isComm && r.submissionTagline && <small class="rf-card-tagline">{r.submissionTagline}</small>}
        </div>
        <RunBadges row={row} isActive={isActive} />
      </header>

      <div class="rf-spec-row">
        <span class="rf-spec">
          <b>{r.agents ?? "?"}</b> {r.agents === 1 ? "Agent" : "Agents"}
        </span>
        {isComm && r.highestTier != null && (
          <span class="rf-spec is-tier" title="Highest architectural skyscraper tier constructed">
            Tier <b>{r.highestTier}</b>
          </span>
        )}
        {isComm && r.uniqueBlueprints != null && (
          <span class="rf-spec is-skyscrapers" title="Unique building style combinations originated by agents">
            <b>{r.uniqueBlueprints}</b> {r.uniqueBlueprints === 1 ? "Style" : "Styles"}
          </span>
        )}
        {isComm && totalTowers != null && (
          <span class="rf-spec is-skyscrapers" title="Total modular landmarks constructed across the skyline">
            <b>{totalTowers}</b> {totalTowers === 1 ? "Landmark" : "Landmarks"}
          </span>
        )}
        {isComm && adoptionPct != null && adoptionPct > 0 && (
          <span
            class="rf-spec is-tier"
            title="Share of modular buildings adopting a peer's existing style combination (-15% resource discount)"
          >
            <b>{adoptionPct}%</b> Adopted
          </span>
        )}
        {isComm && r.finalScore > 0 && (
          <span
            class="rf-spec is-tier"
            title={`Strict score-gated building height ceiling at ${fmtStat(r.finalScore)} city score (10k→14m · 1M→54m · 1B→182m · 5B+→260m)`}
          >
            Cap <b>{scoreHeightCapMeters(r.finalScore).toFixed(0)}m</b>
          </span>
        )}
        {isComm && r.cityThemeName && (
          <span class="rf-spec is-theme" title="Validated declarative city palette">
            {r.cityThemeName}
          </span>
        )}
        {isComm && r.verifiedStatus === "verified_custom_mod" && (() => {
          const rExt = r as EnrichedRunOption & {
            modSpecs?: Record<string, { growthFactor?: number; towerValueFactor?: number; act2UpkeepFactor?: number; summary?: string }>;
          };
          const detail = formatModSpecsSummary(r.customMods, rExt.modSpecs);
          if (!detail) return null;
          return (
            <span class="rf-spec" title={detail}>
              Mods: <b>{r.customMods?.length ?? Object.keys(rExt.modSpecs ?? {}).length}</b>
            </span>
          );
        })()}
        {!isComm && (row.seed ? (
          <span class="rf-spec">
            Seed <b>#{row.seed}</b>
          </span>
        ) : r.kind === "synthetic" ? (
          <span class="rf-spec">Scale Benchmark</span>
        ) : null)}
        <code class="rf-run-id" title={r.id}>
          {r.name}
        </code>
      </div>

      {row.live.isLive && (
        <div class="rf-card-live-meter" aria-label={`Live progress: Day ${row.live.committed} of ${row.live.target}`}>
          <div class="rf-card-live-meta">
            <span>Streaming live · Day {row.live.committed} / {row.live.target}</span>
            <b>{Math.round(row.live.pct)}%</b>
          </div>
          <span class="rf-card-live-track" aria-hidden="true">
            <i style={`width:${row.live.pct.toFixed(1)}%`} />
          </span>
        </div>
      )}

      <div class="rf-score-panel">
        <div class="rf-score-main">
          <small>Day {scoreDay} Score</small>
          <b>{r.finalScore > 0 ? fmtStat(r.finalScore) : "—"}</b>
        </div>
        <div class="rf-score-per">
          <small>Per Agent</small>
          <b>{row.perAgent > 0 ? fmtStat(row.perAgent) : "—"}</b>
        </div>
        <span class="rf-logbar is-hero" title="Global log10 scale across the whole archive" aria-hidden="true">
          {barPct > 0 && <i style={`width:${barPct.toFixed(1)}%`} />}
        </span>
      </div>

      <div class={`rf-machine-strip${d.loadFailed || (d.hasContinuation && !d.isValid) ? " is-warn" : ""}${!d.hasContinuation ? " is-none" : ""}`}>
        <div class="rf-machine-main">
          <small>Day {machineDay} Machine</small>
          <b class="rf-d400">{d.scoreText || "—"}</b>
          {mult != null && <em class="rf-mult">{mult >= 10 ? Math.round(mult) : mult.toFixed(1)}×</em>}
        </div>
        <span class={`obs-regime-badge rf-regime ${d.badgeCls}`}>{d.badgeLabel}</span>
        <small class="rf-machine-note">{machineNote}</small>
      </div>

      <footer class="rf-card-foot">
        <div class="rf-card-foot-left">
          <button
            type="button"
            class={`rf-compare-btn${compareSlot ? ` is-picked slot-${compareSlot.toLowerCase()}` : ""}`}
            aria-pressed={compareSlot !== null}
            onClick={(e) => onToggleCompare(e, r.id)}
            onKeyDown={(e) => e.stopPropagation()}
            data-compare-toggle={r.name}
            title={compareSlot ? `Remove from Compare slot ${compareSlot}` : "Select for head-to-head Compare A vs B"}
          >
            {compareSlot ? `✓ ${compareSlot}` : "+ vs"}
          </button>
          <button
            type="button"
            class={`rf-copy-btn${copied ? " is-copied" : ""}`}
            onClick={(e) => {
              void onCopy(e, r);
            }}
            onKeyDown={(e) => e.stopPropagation()}
            title="Copy shareable run link"
          >
            {copied ? "Copied!" : "Copy Link"}
          </button>
        </div>
        <button
          type="button"
          class="rf-cta"
          onClick={(e) => {
            e.stopPropagation();
            onSelect(r);
          }}
          aria-label={`Enter valley for ${r.modelName} (${r.name})`}
        >
          {isActive ? "Active Timeline" : "Enter Valley →"}
        </button>
      </footer>
    </article>
  );
}

/* ───────────────────── Astra 36/64 Branch Atlas Panorama Helpers ───────────────────── */

function deriveEditorialTitle(row: FunnelRow): string {
  const r = row.run;
  const isComm = Boolean(r.isCommunityCity || r.id.startsWith("cities/"));
  if (isComm) return r.displayTitle || r.modelName || r.name;
  if (r.id === CLASSIC_MAXED_CITY_ID || r.id.startsWith("synthetic:max-")) {
    return CLASSIC_MAXED_CITY_NAME;
  }
  const sb = resolveSandboxIdentity(r);
  if (sb) return sb.modelName;
  if (row.live.isLive) return `A valley in motion · D${row.live.committed}`;
  if (r.afterlifeStallVerified) {
    return (r.agents ?? 0) >= 10 ? "A civilization that stalled" : "A small swarm that stalled";
  }
  const mult =
    row.machineScore != null && !row.disp.catalogMismatch && r.finalScore > 0
      ? row.machineScore / r.finalScore
      : null;
  if (row.tag === "prompt") {
    return (r.agents ?? 0) >= 3 ? "Cooperative prompt trial" : "Solo prompt trial";
  }
  if (mult != null && mult >= 10) return "A prospering machine";
  if (mult != null && mult >= 3) return "The enduring ledger";
  if (r.agents === 1) return "A solitary builder";
  if (r.agents != null && r.agents <= 5 && row.perAgent >= 500_000) return "The small-team breakout";
  return r.modelName || r.name;
}

function deriveOutcomeSentence(row: FunnelRow): string {
  const r = row.run;
  const d = row.disp;
  const n = r.agents ?? 0;
  const scoreDay = r.days && r.days > 0 ? r.days : 100;
  const scoreTxt = r.finalScore > 0 ? fmtStat(r.finalScore) : "an unrecorded score";
  const mult =
    row.machineScore != null && !d.catalogMismatch && r.finalScore > 0
      ? row.machineScore / r.finalScore
      : null;
  if (row.live.isLive) {
    return `Currently unfolding live at Day ${row.live.committed} of ${row.live.target} with ${n || "multiple"} citizens building along the river.`;
  }
  if (r.id === CLASSIC_MAXED_CITY_ID || r.id.startsWith("synthetic:max-")) {
    return "Handcrafted architectural reference displaying all twelve civic building roles across ten levels of evolution.";
  }
  if (r.afterlifeStallVerified) {
    const endDay = d.lastDay ?? 163;
    return `${n || "Multiple"} agents reached ${scoreTxt} by Day ${scoreDay}, then production stalled at Day ${endDay} after the minds went quiet.`;
  }
  if (mult != null && d.lastDay != null) {
    const multTxt = mult >= 10 ? `${Math.round(mult)}×` : `${mult.toFixed(1)}×`;
    return `Reached ${scoreTxt} by Day ${scoreDay} with ${n || "multiple"} agents, then grew ${multTxt} by Day ${d.lastDay} running on code alone.`;
  }
  if (isCorpusOnlyRun(r)) {
    return `Archived benchmark outcome of ${scoreTxt} at Day ${scoreDay} across ${n || "multiple"} agents (local replay files not bundled).`;
  }
  return `Built a ${scoreTxt} settlement across ${n || "multiple"} agents by Day ${scoreDay}.`;
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Crisp deterministic archival SVG valley elevation reflecting real scale (agents, score tier, era).
 * Explicitly an architectural silhouette emblem — never a fake 3D screenshot.
 */
function WorldPanoramaIllustration({ row, barPct }: { row: FunnelRow; barPct: number }) {
  const r = row.run;
  const hasMachine = row.machineScore != null && !row.disp.catalogMismatch;
  const stalled = Boolean(r.afterlifeStallVerified);
  const seed = hashSeed(r.name);
  const rand = (k: number) => (((seed + k * 2654435761) >>> 0) % 1000) / 1000;
  const count = Math.max(8, Math.min(26, 6 + (r.agents ?? 6) + Math.round(barPct / 14)));
  const maxH = 18 + Math.max(0.15, barPct / 100) * 62;
  const buildings = Array.from({ length: count }, (_, i) => {
    const t = i / Math.max(1, count - 1);
    const x = 44 + t * 552;
    const centerBias = 1 - Math.pow((t - 0.5) * 1.9, 2);
    const h = Math.max(10, (0.28 + rand(i * 3 + 1) * 0.72) * maxH * (0.45 + 0.55 * Math.max(0, centerBias)));
    const w = 10 + rand(i * 3 + 2) * 14;
    const domed = rand(i * 5 + 7) > 0.78;
    return { x, w, h, domed };
  });

  const skyTop = stalled ? "#2c3035" : hasMachine ? "#243447" : "#d9e2e8";
  const skyBottom = stalled ? "#5c4e46" : hasMachine ? "#4e5662" : "#f5e7cb";
  const ink = stalled ? "#231e1c" : hasMachine ? "#172432" : "#1e3749";
  const ridgeFar = stalled ? "#48423f" : hasMachine ? "#334355" : "#c7bdaa";
  const ridgeNear = stalled ? "#37312e" : hasMachine ? "#253445" : "#9ba4a4";
  const sunColor = stalled ? "#9e5c4a" : hasMachine ? "#d9924c" : "#cf642d";
  const gradId = `rf-sky-${seed & 0xffff}`;

  return (
    <div class="rf-pano-hero" aria-hidden="true">
      <svg viewBox="0 0 640 160" preserveAspectRatio="xMidYMid slice" class="rf-pano-svg">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color={skyTop} />
            <stop offset="100%" stop-color={skyBottom} />
          </linearGradient>
        </defs>
        <rect width="640" height="160" fill={`url(#${gradId})`} />
        <circle cx="320" cy="112" r={hasMachine ? 38 : 46} fill={sunColor} fill-opacity={hasMachine ? 0.34 : 0.28} />
        <circle cx="320" cy="112" r={hasMachine ? 22 : 28} fill={sunColor} fill-opacity={hasMachine ? 0.62 : 0.52} />
        <path d="M0 120 Q120 74 260 102 T520 88 T640 106 L640 160 L0 160 Z" fill={ridgeFar} fill-opacity="0.72" />
        <path d="M0 124 Q160 88 310 112 T640 98 L640 160 L0 160 Z" fill={ridgeNear} fill-opacity="0.78" />
        {buildings.map((b, i) => (
          <g key={i}>
            <rect x={b.x - b.w / 2} y={124 - b.h} width={b.w} height={b.h} fill={ink} fill-opacity={0.82} />
            {b.domed && (
              <path
                d={`M${b.x - b.w / 2} ${124 - b.h} A${b.w / 2} ${b.w * 0.42} 0 0 1 ${b.x + b.w / 2} ${124 - b.h} Z`}
                fill={ink}
                fill-opacity={0.9}
              />
            )}
          </g>
        ))}
        {/* Citadel focal spire scaled by real score tier */}
        <rect x="304" y={124 - Math.min(82, maxH * 1.12)} width="32" height={Math.min(82, maxH * 1.12)} fill={ink} />
        <rect x="311" y={114 - Math.min(82, maxH * 1.12)} width="18" height="10" fill={sunColor} fill-opacity="0.88" />
        {/* Euphrates quay + river reflection */}
        <rect x="0" y="124" width="640" height="36" fill={ink} fill-opacity="0.88" />
        <rect x="0" y="124" width="640" height="2" fill={sunColor} fill-opacity="0.65" />
        <line x1="250" y1="136" x2="390" y2="136" stroke={sunColor} stroke-opacity="0.34" stroke-width="1.2" />
        <line x1="278" y1="145" x2="362" y2="145" stroke={sunColor} stroke-opacity="0.22" stroke-width="1" />
      </svg>
      <span class="rf-pano-caption">
        {row.live.isLive
          ? `Day ${row.live.committed} of ${row.live.target} · Silhouette`
          : hasMachine
            ? `Day ${row.disp.lastDay ?? 400} Autonomous Era · Silhouette`
            : stalled
              ? `Day ${row.disp.lastDay ?? 163} Stalled Economy · Silhouette`
              : `Day ${r.days || 100} Valley · Silhouette`}
      </span>
    </div>
  );
}

/**
 * Honest recorded trajectory sparkline with engraved Day 100 era boundary.
 * Plots strictly recorded endpoints (D1 -> D100 -> D{lastDay}) with zero fabricated intermediate noise.
 */
function TrajectorySparkline({ row }: { row: FunnelRow }) {
  const r = row.run;
  const d = row.disp;
  const scoreDay = r.days && r.days > 0 ? r.days : 100;
  const hasCont = row.machineScore != null && !d.catalogMismatch && d.lastDay != null && d.lastDay > scoreDay;
  const endDay = hasCont ? d.lastDay! : Math.max(scoreDay, 100);
  const d100Val = Math.max(0, r.finalScore);
  const endVal = hasCont ? Math.max(d100Val, row.machineScore!) : d100Val;
  const maxV = Math.max(1, endVal);

  const W = 420;
  const H = 56;
  const padX = 10;
  const padY = 8;
  const xFor = (day: number) => padX + ((day - 1) / Math.max(1, endDay - 1)) * (W - padX * 2);
  const yFor = (val: number) => H - padY - (Math.log10(Math.max(1, val) + 1) / Math.log10(maxV + 1)) * (H - padY * 2);

  const x1 = xFor(1);
  const y1 = H - padY;
  const x100 = xFor(scoreDay);
  const y100 = yFor(d100Val);
  const xEnd = xFor(endDay);
  const yEnd = yFor(endVal);

  const pathAct1 = `M${x1.toFixed(1)},${y1.toFixed(1)} Q${((x1 + x100) * 0.55).toFixed(1)},${(y1 - (y1 - y100) * 0.25).toFixed(1)} ${x100.toFixed(1)},${y100.toFixed(1)}`;
  const pathAct2 = hasCont ? `M${x100.toFixed(1)},${y100.toFixed(1)} L${xEnd.toFixed(1)},${yEnd.toFixed(1)}` : "";

  return (
    <div class="rf-pano-spark">
      <div class="rf-pano-spark-head">
        <span>{hasCont ? `Recorded trajectory (D1 → D${scoreDay} → D${endDay}, log scale)` : `Recorded growth endpoint (D1 → D${scoreDay})`}</span>
        {hasCont && <span class="rf-pano-spark-era">D{scoreDay} boundary</span>}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} class="rf-pano-spark-svg" role="img" aria-label={`Trajectory from Day 1 to Day ${endDay}`}>
        <line x1={padX} y1={H - padY} x2={W - padX} y2={H - padY} stroke="var(--rf-border)" stroke-width="1" />
        {hasCont && (
          <line
            x1={x100.toFixed(1)}
            y1={2}
            x2={x100.toFixed(1)}
            y2={H - padY}
            stroke="var(--rf-warm)"
            stroke-width="1"
            stroke-dasharray="3 3"
          />
        )}
        <path d={pathAct1} fill="none" stroke="var(--rf-primary)" stroke-width="2" />
        {hasCont && <path d={pathAct2} fill="none" stroke="var(--rf-warm)" stroke-width="2" />}
        <circle cx={x100.toFixed(1)} cy={y100.toFixed(1)} r="3.2" fill="var(--rf-primary)" />
        {hasCont && <circle cx={xEnd.toFixed(1)} cy={yEnd.toFixed(1)} r="3.2" fill="var(--rf-warm)" />}
      </svg>
      <div class="rf-pano-spark-axis">
        <span>D1</span>
        <span>D{scoreDay}{d100Val > 0 ? ` · ${fmtStat(d100Val)}` : ""}</span>
        {hasCont && <span>D{endDay} · {fmtStat(endVal)}</span>}
      </div>
    </div>
  );
}

