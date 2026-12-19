/**
 * Project Eridu — Interactive 4-Beat "Why Policies Compound" Story Walkthrough (EX-1).
 *
 * Pure, props-driven floating narrative card helping first-time educators, YouTubers,
 * researchers, and frontier-lab visitors grasp what ERiDU measures in < 45 seconds:
 *   1. Agents Playing & Policies (LLMs author ordered programs & signals, then sleep)
 *   2. Division of Labor & Trade (comparative advantage & automated transfer webs)
 *   3. Agents Removed · 0 LLM Calls (Day 100→400 autonomous machine compounding vs stalls)
 *   4. Compare Frontier Models (strategic gap across models & scales over time)
 *
 * Strictly uses live empirical metrics passed in — NEVER fabricates scores or telemetry.
 */

import { useEffect } from "preact/hooks";
import { fmtStat } from "./brand";

export type StoryBeatId =
  | "agents-policies"
  | "division-of-labor"
  | "agents-removed"
  | "compare-models";

export interface StoryWalkthroughContext {
  modelTitle: string;
  agentCount: number;
  day: number;
  totalDays: number;
  score: number | null;
  totalPolicies: number;
  asleepCount: number;
  policyCartSharePct: number | null;
  hasAct2: boolean;
  isShowcaseCity: boolean;
  act2Day: number | null;
  act2ScoreText: string | null;
  act2MultText: string | null;
  act2StallDay: number | null;
}

export interface StoryWalkthroughBeat {
  id: StoryBeatId;
  index: number;
  eyebrow: string;
  title: string;
  body: string;
  evidence: string;
  accent: "gold" | "lapis" | "terra" | "brass";
}

export const STORY_BEAT_IDS: readonly StoryBeatId[] = [
  "agents-policies",
  "division-of-labor",
  "agents-removed",
  "compare-models",
] as const;

/** Build the 4 walkthrough beats grounded strictly in the active run's real empirical stats. */
export function buildStoryWalkthroughBeats(ctx: StoryWalkthroughContext): StoryWalkthroughBeat[] {
  const nAgents = Math.max(1, ctx.agentCount);
  const scoreStr = ctx.score != null && Number.isFinite(ctx.score) ? fmtStat(ctx.score) : "—";
  const tradeEvidence =
    ctx.policyCartSharePct != null && Number.isFinite(ctx.policyCartSharePct)
      ? `${Math.round(ctx.policyCartSharePct)}% of today's transfers are policy-automated across ${nAgents} districts`
      : `${nAgents} specialized districts linked by recorded daily transfers`;

  const act2Evidence = !ctx.hasAct2
    ? ctx.isShowcaseCity
      ? "Handcrafted L1–L10 showcase — switch to any recorded AI run to explore Days 100→400"
      : "No Act II continuation recorded for this run — open the Atlas to inspect a run with Days 100→400"
    : ctx.act2StallDay != null
      ? `Zero LLM calls after Day ${ctx.totalDays} · Stalled at Day ${ctx.act2StallDay} (${ctx.act2ScoreText ?? "—"})`
      : `0 LLM calls · Day ${ctx.act2Day ?? ctx.totalDays + 1}: ${ctx.act2ScoreText ?? "—"}${ctx.act2MultText && ctx.act2MultText !== "—" ? ` (${ctx.act2MultText} vs D${ctx.totalDays})` : ""}`;

  return [
    {
      id: "agents-policies",
      index: 0,
      eyebrow: "Act I · Agents Playing",
      title: "Agents Write Programs, Not Clicks",
      body: "Instead of micromanaging every turn, LLM agents write ordered when/do policies and named signals, then go to sleep while their districts run autonomously.",
      evidence: `${ctx.modelTitle} · Day ${ctx.day}/${ctx.totalDays} · ${fmtStat(ctx.totalPolicies)} policies · ${ctx.asleepCount}/${nAgents} asleep · Score ${scoreStr}`,
      accent: "gold",
    },
    {
      id: "division-of-labor",
      index: 1,
      eyebrow: "Supply Chains & Trade",
      title: "Emergent Division of Labor",
      body: "Models that coordinate comparative advantage—wiring grain, brick, cloth, and wine pipelines across districts—out-compound isolated solo builders.",
      evidence: tradeEvidence,
      accent: "lapis",
    },
    {
      id: "agents-removed",
      index: 2,
      eyebrow: "Act II · 0 LLM Calls",
      title: "Remove the Agents — Watch the Machine",
      body: "At Day 100 every LLM is shut off forever. Only their policies and signals remain: sound economic architectures keep compounding while brittle ones stall.",
      evidence: act2Evidence,
      accent: "terra",
    },
    {
      id: "compare-models",
      index: 3,
      eyebrow: "The Strategic Gap",
      title: "Compare Frontier Models Over Time",
      body: "Static benchmarks grade isolated prompts; ERiDU reveals which models engineer self-sustaining systems. Overlay rival curves in Production or compare runs in Findings.",
      evidence: "Use vs Rival in the Production bar graph, or open Findings to compare all frontier labs",
      accent: "brass",
    },
  ];
}

export interface StoryWalkthroughCardProps {
  active: boolean;
  beatIndex: number;
  autoAdvancing: boolean;
  context: StoryWalkthroughContext;
  /** True when the Pop-Out Production Stage is open so the card anchors cleanly above it without collision. */
  productionOpen?: boolean;
  theme?: "dark" | "light";
  onSelectBeat: (index: number) => void;
  onPrev: () => void;
  onNext: () => void;
  onToggleAuto: () => void;
  onClose: () => void;
  /** Beat 3 optional CTA when viewing a showcase / non-Act-II run. */
  onLoadRecordedAct2Run?: () => void;
  /** Beat 4 CTAs. */
  onOpenFindings?: () => void;
  onOpenBrowseRuns?: () => void;
}

export function StoryWalkthroughCard(props: StoryWalkthroughCardProps) {
  const {
    active,
    beatIndex,
    autoAdvancing,
    context,
    productionOpen = false,
    theme,
    onSelectBeat,
    onPrev,
    onNext,
    onToggleAuto,
    onClose,
    onLoadRecordedAct2Run,
    onOpenFindings,
    onOpenBrowseRuns,
  } = props;

  const beats = buildStoryWalkthroughBeats(context);
  const safeIdx = Math.max(0, Math.min(beats.length - 1, beatIndex));
  const beat = beats[safeIdx]!;
  const isFirst = safeIdx === 0;
  const isLast = safeIdx === beats.length - 1;

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, onClose]);

  if (!active) return null;

  return (
    <aside
      class={`etd-story-card accent-${beat.accent}${productionOpen ? " is-elevated" : ""}`}
      role="region"
      aria-label={`ERiDU Story Walkthrough — Step ${safeIdx + 1} of ${beats.length}: ${beat.title}`}
      aria-live="polite"
      data-theme={theme}
      data-story-beat={beat.id}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" && !isFirst) {
          e.preventDefault();
          e.stopPropagation();
          onPrev();
        } else if (e.key === "ArrowRight") {
          e.preventDefault();
          e.stopPropagation();
          if (isLast) onClose();
          else onNext();
        }
      }}
    >
      <div class="etd-story-top">
        <div class="etd-story-steps" role="tablist" aria-label="Walkthrough beats">
          {beats.map((b, i) => (
            <button
              key={b.id}
              type="button"
              role="tab"
              aria-selected={i === safeIdx}
              aria-label={`Beat ${i + 1}: ${b.title}`}
              class={`etd-story-seg${i === safeIdx ? " is-current" : i < safeIdx ? " is-done" : ""}`}
              onClick={() => onSelectBeat(i)}
            />
          ))}
        </div>
        <span class="etd-story-count">{safeIdx + 1} / {beats.length}</span>
        <button
          type="button"
          class={`etd-story-auto${autoAdvancing ? " is-on" : ""}`}
          onClick={onToggleAuto}
          aria-pressed={autoAdvancing}
          title={autoAdvancing ? "Pause auto-advance" : "Resume auto-advance"}
        >
          {autoAdvancing ? "Auto ❚❚" : "Auto ▸"}
        </button>
        <button
          type="button"
          class="etd-story-close"
          onClick={onClose}
          aria-label="Exit Story Walkthrough"
          title="Exit walkthrough (Esc)"
        >
          ×
        </button>
      </div>

      <div class="etd-story-body">
        <span class="etd-story-eyebrow">{beat.eyebrow}</span>
        <h4 class="etd-story-title">{beat.title}</h4>
        <p class="etd-story-copy">{beat.body}</p>
        <div class="etd-story-evidence">{beat.evidence}</div>
      </div>

      <footer class="etd-story-foot">
        <button
          type="button"
          class="etd-story-btn ghost"
          disabled={isFirst}
          onClick={onPrev}
        >
          ← Prev
        </button>

        <div class="etd-story-ctas">
          {beat.id === "agents-removed" && !context.hasAct2 && onLoadRecordedAct2Run && (
            <button type="button" class="etd-story-btn accent" onClick={onLoadRecordedAct2Run}>
              Load Recorded AI Run →
            </button>
          )}
          {beat.id === "compare-models" && onOpenFindings && (
            <button type="button" class="etd-story-btn accent" onClick={onOpenFindings}>
              Open Findings
            </button>
          )}
          {beat.id === "compare-models" && onOpenBrowseRuns && (
            <button type="button" class="etd-story-btn ghost" onClick={onOpenBrowseRuns}>
              Browse Runs
            </button>
          )}
          <button
            type="button"
            class="etd-story-btn primary"
            onClick={isLast ? onClose : onNext}
          >
            {isLast ? "Finish ✓" : "Next →"}
          </button>
        </div>
      </footer>
    </aside>
  );
}
