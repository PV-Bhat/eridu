/**
 * Project ERiDU — Autonomous Regime Explorer (`research/regime-explorer.tsx`, v12.3.0)
 *
 * Interactive explorer for all 179 Act II continuations (12 Accelerating,
 * 136 Near-linear, 26 Decelerating, 4 Stalled, 1 Reversal) backed by the
 * test-locked `CORPUS_RUN_SNAPSHOT` in `eval-comparison.ts`.
 *
 * Visitors can filter by regime, lab, and team size N, inspect Day 100 -> Day 400
 * score multipliers and 30-day acceleration ratios in tabular mono, and click any
 * city row to step straight into Act II.
 */

import { useEffect, useMemo, useState } from "preact/hooks";
import { fmtStat, resolveModelBrand, type ModelLabId } from "../brand";
import { LAB_IDENTITIES, LabIcon } from "../ui/lab-brand";
import {
  CORPUS_RUN_SNAPSHOT,
  EVAL_SCALING_NS,
  type EvalCorpusRunLike,
} from "./eval-comparison";
import type { PromptFraming } from "./model-cards-data";
import "./regime-explorer.css";

export type RegimeKind = "accelerating" | "linear" | "decelerating" | "stalled" | "reversal";

export type RegimeSortKey = "multiple" | "accelRatio" | "lastScore" | "d100Score" | "agents";

export interface RegimeEntry {
  runId: string;
  modelKey: string;
  modelShort: string;
  labId: ModelLabId;
  labName: string;
  labShort: string;
  agents: number;
  seed: string;
  framing: PromptFraming;
  d100Score: number;
  lastScore: number;
  lastDay: number;
  /** `lastScore / d100Score` rounded to 2 decimals. */
  multiple: number;
  /** Recorded 30-day gain acceleration ratio (`null` on stalled/reversal runs that stopped early). */
  accelRatio: number | null;
  regime: RegimeKind;
  stallVerified: boolean;
}

export interface RegimeFilterState {
  regime: RegimeKind | "all";
  lab: ModelLabId | "all";
  agents: number | "all";
  sortBy: RegimeSortKey;
  sortDir: "desc" | "asc";
}

export interface RegimeCounts {
  all: number;
  accelerating: number;
  linear: number;
  decelerating: number;
  stalled: number;
  reversal: number;
}

export interface RegimeExplorerProps {
  /** Optional run list (defaults to `CORPUS_RUN_SNAPSHOT`, yielding all 179 continuations). */
  runs?: readonly EvalCorpusRunLike[];
  /** Initial regime filter tab (defaults to `"all"`). */
  initialRegime?: RegimeKind | "all";
  /** Theme hint for lab emblems (auto-detects `[data-theme="dark"]` if omitted). */
  theme?: "light" | "dark";
  /** Clicking any city steps straight into Act II on that run and day. */
  onOpenAct2Run: (runId: string, targetDay: number) => void;
  /** Optional close handler (binds Escape). */
  onClose?: () => void;
}

export const REGIME_META: Readonly<
  Record<RegimeKind, { label: string; shortLabel: string; swatchClass: string }>
> = {
  accelerating: { label: "Accelerating", shortLabel: "Accelerating", swatchClass: "re-reg--accel" },
  linear: { label: "Steady growth", shortLabel: "Steady growth", swatchClass: "re-reg--linear" },
  decelerating: { label: "Decelerating", shortLabel: "Decelerating", swatchClass: "re-reg--decel" },
  stalled: { label: "Stalled", shortLabel: "Stalled", swatchClass: "re-reg--stall" },
  reversal: { label: "Went backwards", shortLabel: "Went backwards", swatchClass: "re-reg--rev" },
};

const REGIME_ORDER: readonly RegimeKind[] = [
  "accelerating",
  "linear",
  "decelerating",
  "stalled",
  "reversal",
];

function isValidRegime(raw?: string): raw is RegimeKind {
  return (
    raw === "accelerating" ||
    raw === "linear" ||
    raw === "decelerating" ||
    raw === "stalled" ||
    raw === "reversal"
  );
}

/** Pure builder converting corpus runs into typed Act II continuation entries. */
export function buildRegimeEntries(
  runs: readonly EvalCorpusRunLike[] = CORPUS_RUN_SNAPSHOT,
): RegimeEntry[] {
  const entries: RegimeEntry[] = [];
  for (const r of runs) {
    const af = r.afterlife;
    if (
      !af ||
      typeof af.d100Score !== "number" ||
      af.d100Score <= 0 ||
      typeof af.lastScore !== "number" ||
      !Number.isFinite(af.lastScore) ||
      !isValidRegime(af.regime)
    ) {
      continue;
    }
    const runId = (r.name ?? "").trim();
    const rawCandidate = (r.raw_model ?? r.model ?? "").trim();
    if (!runId || !rawCandidate) continue;
    const brand = resolveModelBrand(rawCandidate, runId);
    const agents = typeof r.n === "number" && Number.isFinite(r.n) ? r.n : 0;
    const lastDay =
      typeof af.lastDay === "number" && Number.isFinite(af.lastDay)
        ? af.lastDay
        : typeof af.to === "number" && Number.isFinite(af.to)
          ? af.to
          : 400;
    const multiple = Math.round((af.lastScore / af.d100Score) * 100) / 100;
    const accelRatio =
      typeof af.accelRatio === "number" && Number.isFinite(af.accelRatio)
        ? Math.round(af.accelRatio * 1000) / 1000
        : null;

    entries.push({
      runId,
      modelKey: brand.modelName,
      modelShort: brand.modelShort,
      labId: brand.labId,
      labName: brand.labName,
      labShort: brand.labShort,
      agents,
      seed: (r.seed ?? "").trim() || "n/a",
      framing: r.prompt_framing === "contrib" ? "contrib" : "standard",
      d100Score: af.d100Score,
      lastScore: af.lastScore,
      lastDay,
      multiple,
      accelRatio,
      regime: af.regime,
      stallVerified: Boolean(af.stallVerified),
    });
  }
  return entries;
}

/** Exact per-regime counts for a list of continuation entries. */
export function computeRegimeCounts(entries: readonly RegimeEntry[]): RegimeCounts {
  const counts: RegimeCounts = {
    all: entries.length,
    accelerating: 0,
    linear: 0,
    decelerating: 0,
    stalled: 0,
    reversal: 0,
  };
  for (const e of entries) {
    counts[e.regime]++;
  }
  return counts;
}

/** Filter and sort continuation entries deterministically. */
export function filterAndSortRegimeEntries(
  entries: readonly RegimeEntry[],
  filter: RegimeFilterState,
): RegimeEntry[] {
  const filtered = entries.filter((e) => {
    if (filter.regime !== "all" && e.regime !== filter.regime) return false;
    if (filter.lab !== "all" && e.labId !== filter.lab) return false;
    if (filter.agents !== "all" && e.agents !== filter.agents) return false;
    return true;
  });

  const dir = filter.sortDir === "asc" ? 1 : -1;
  return [...filtered].sort((a, b) => {
    let diff = 0;
    if (filter.sortBy === "multiple") {
      diff = a.multiple - b.multiple;
    } else if (filter.sortBy === "accelRatio") {
      const av = a.accelRatio;
      const bv = b.accelRatio;
      if (av === null && bv === null) diff = a.multiple - b.multiple;
      else if (av === null) return 1; // keep null accelRatio (stalled/reversal) cleanly at bottom
      else if (bv === null) return -1;
      else diff = av - bv;
    } else if (filter.sortBy === "lastScore") {
      diff = a.lastScore - b.lastScore;
    } else if (filter.sortBy === "d100Score") {
      diff = a.d100Score - b.d100Score;
    } else if (filter.sortBy === "agents") {
      diff = a.agents - b.agents || a.multiple - b.multiple;
    }
    if (diff !== 0) return diff * dir;
    return b.multiple - a.multiple || a.runId.localeCompare(b.runId);
  });
}

export function formatRegimeMultiple(multiple: number): string {
  if (!Number.isFinite(multiple)) return "n/a";
  return multiple >= 100 ? `${multiple.toFixed(1)}×` : `${multiple.toFixed(2)}×`;
}

export function formatAccelRatio(accelRatio: number | null, stallVerified: boolean): string {
  if (accelRatio === null || !Number.isFinite(accelRatio)) {
    return stallVerified ? "Stopped" : "n/a";
  }
  return `${accelRatio.toFixed(2)}×`;
}

function detectDarkTheme(propTheme?: "light" | "dark"): boolean {
  if (propTheme === "dark") return true;
  if (propTheme === "light") return false;
  if (typeof document === "undefined") return false;
  const themed = document.querySelector("[data-theme]");
  return themed?.getAttribute("data-theme") === "dark";
}

export function RegimeExplorer({
  runs = CORPUS_RUN_SNAPSHOT,
  initialRegime = "all",
  theme,
  onOpenAct2Run,
  onClose,
}: RegimeExplorerProps) {
  const [regime, setRegime] = useState<RegimeKind | "all">(initialRegime);
  const [lab, setLab] = useState<ModelLabId | "all">("all");
  const [agents, setAgents] = useState<number | "all">("all");
  const [sortBy, setSortBy] = useState<RegimeSortKey>("multiple");
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc");

  const isDark = detectDarkTheme(theme);

  useEffect(() => {
    if (!onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const allEntries = useMemo(() => buildRegimeEntries(runs), [runs]);
  const counts = useMemo(() => computeRegimeCounts(allEntries), [allEntries]);

  const labOptions = useMemo(() => {
    const labMap = new Map<ModelLabId, number>();
    for (const e of allEntries) {
      labMap.set(e.labId, (labMap.get(e.labId) ?? 0) + 1);
    }
    return [...labMap.entries()]
      .sort((a, b) => (LAB_IDENTITIES[a[0]]?.order ?? 99) - (LAB_IDENTITIES[b[0]]?.order ?? 99))
      .map(([labId, count]) => ({
        labId,
        label: LAB_IDENTITIES[labId]?.shortName ?? labId,
        count,
      }));
  }, [allEntries]);

  const visibleEntries = useMemo(
    () => filterAndSortRegimeEntries(allEntries, { regime, lab, agents, sortBy, sortDir }),
    [allEntries, regime, lab, agents, sortBy, sortDir],
  );

  const hasActiveFilter = regime !== "all" || lab !== "all" || agents !== "all";

  const resetFilters = () => {
    setRegime("all");
    setLab("all");
    setAgents("all");
  };

  return (
    <section class="re-panel" aria-label="Autonomous regime explorer">
      <header class="re-head">
        <div class="re-head-copy">
          <h2 class="re-title">Autonomous regime explorer</h2>
          <p class="re-subtitle">
            {counts.all} Act II continuations (Days 100 → 400 · 0 model calls). City geometry stays as built on Day 100; click any row to inspect Act II.
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            class="re-close-btn"
            onClick={onClose}
            aria-label="Close regime explorer"
            title="Close regime explorer (Esc)"
          >
            ×
          </button>
        )}
      </header>

      {/* Proportional Distribution Bar */}
      <div
        class="re-dist-bar"
        role="img"
        aria-label={`Continuation regime distribution across ${counts.all} runs: ${counts.accelerating} accelerating, ${counts.linear} steady growth, ${counts.decelerating} decelerating, ${counts.stalled} stalled, ${counts.reversal} went backwards`}
      >
        {REGIME_ORDER.map((rk) =>
          counts[rk] > 0 ? (
            <span
              key={rk}
              class={`re-dist-seg ${REGIME_META[rk].swatchClass}`}
              style={{ flexGrow: counts[rk] }}
              title={`${REGIME_META[rk].label}: ${counts[rk]} of ${counts.all}`}
            />
          ) : null,
        )}
      </div>

      {/* Regime Filter Tabs */}
      <div class="re-regime-tabs" role="tablist" aria-label="Filter by continuation regime">
        <button
          type="button"
          role="tab"
          aria-selected={regime === "all"}
          data-regime-tab="all"
          class={"re-tab" + (regime === "all" ? " is-active" : "")}
          onClick={() => setRegime("all")}
        >
          <span>All regimes</span>
          <span class="re-tab-n">{counts.all}</span>
        </button>
        {REGIME_ORDER.map((rk) => (
          <button
            key={rk}
            type="button"
            role="tab"
            aria-selected={regime === rk}
            data-regime-tab={rk}
            class={"re-tab" + (regime === rk ? " is-active" : "")}
            onClick={() => setRegime(rk)}
          >
            <span class={`re-swatch ${REGIME_META[rk].swatchClass}`} aria-hidden="true" />
            <span>{REGIME_META[rk].label}</span>
            <span class="re-tab-n">{counts[rk]}</span>
          </button>
        ))}
      </div>

      {/* Secondary Filters: Lab, Team Size N, Sort */}
      <div class="re-filters">
        <div class="re-filter-group" role="group" aria-label="Filter by lab">
          <button
            type="button"
            aria-pressed={lab === "all"}
            data-lab-filter="all"
            class={"re-chip-btn" + (lab === "all" ? " is-active" : "")}
            onClick={() => setLab("all")}
          >
            All labs
          </button>
          {labOptions.map((opt) => (
            <button
              key={opt.labId}
              type="button"
              aria-pressed={lab === opt.labId}
              data-lab-filter={opt.labId}
              class={"re-chip-btn" + (lab === opt.labId ? " is-active" : "")}
              onClick={() => setLab(opt.labId)}
            >
              <LabIcon labId={opt.labId} size={12} isDark={isDark} />
              <span>{opt.label}</span>
            </button>
          ))}
        </div>

        <div class="re-filter-row-lower">
          <div class="re-filter-group" role="group" aria-label="Filter by team size N">
            <button
              type="button"
              aria-pressed={agents === "all"}
              data-n-filter="all"
              class={"re-chip-btn" + (agents === "all" ? " is-active" : "")}
              onClick={() => setAgents("all")}
            >
              All N
            </button>
            {EVAL_SCALING_NS.map((nVal) => (
              <button
                key={nVal}
                type="button"
                aria-pressed={agents === nVal}
                data-n-filter={String(nVal)}
                class={"re-chip-btn re-chip-btn--mono" + (agents === nVal ? " is-active" : "")}
                onClick={() => setAgents(nVal)}
              >
                N={nVal}
              </button>
            ))}
          </div>

          <div class="re-sort-wrap">
            <label class="re-sort-label">
              <span>Sort</span>
              <select
                class="re-sort-select"
                aria-label="Sort continuations"
                value={sortBy}
                onChange={(e) => setSortBy((e.currentTarget as HTMLSelectElement).value as RegimeSortKey)}
              >
                <option value="multiple">Act II multiple</option>
                <option value="accelRatio">Acceleration ratio</option>
                <option value="lastScore">Final score</option>
                <option value="d100Score">Day 100 score</option>
                <option value="agents">Team size N</option>
              </select>
            </label>
            <button
              type="button"
              class="re-dir-btn"
              aria-label={sortDir === "desc" ? "Sort ascending" : "Sort descending"}
              title={sortDir === "desc" ? "Descending (click for ascending)" : "Ascending (click for descending)"}
              onClick={() => setSortDir((d) => (d === "desc" ? "asc" : "desc"))}
            >
              {sortDir === "desc" ? "↓" : "↑"}
            </button>
          </div>
        </div>
      </div>

      {/* Status & Count Bar */}
      <div class="re-status-bar">
        <span class="re-status-count" data-visible-count={visibleEntries.length}>
          Showing {visibleEntries.length} of {counts.all} continuations
        </span>
        {hasActiveFilter && (
          <button type="button" class="re-reset-btn" onClick={resetFilters}>
            Reset filters
          </button>
        )}
      </div>

      {/* Tabular Mono Ledger */}
      {visibleEntries.length === 0 ? (
        <div class="re-empty">
          <p class="re-empty-title">No continuations match the current filters.</p>
          <button type="button" class="re-reset-btn" onClick={resetFilters}>
            Show all {counts.all} continuations
          </button>
        </div>
      ) : (
        <div class="re-table-wrap">
          <table class="re-table">
            <thead>
              <tr>
                <th scope="col">City &amp; model</th>
                <th scope="col" class="is-right">N</th>
                <th scope="col">Regime</th>
                <th scope="col" class="is-right">Day 100</th>
                <th scope="col" class="is-right">Final</th>
                <th scope="col" class="is-right">Multiple</th>
                <th scope="col" class="is-right">Accel ratio</th>
                <th scope="col" class="is-right">Inspect</th>
              </tr>
            </thead>
            <tbody>
              {visibleEntries.map((entry) => {
                const meta = REGIME_META[entry.regime];
                return (
                  <tr key={entry.runId} class="re-row" data-run-id={entry.runId} data-regime={entry.regime}>
                    <td>
                      <button
                        type="button"
                        class="re-city-door"
                        title={`Step into Act II for ${entry.runId} (Day ${entry.lastDay})`}
                        onClick={() => onOpenAct2Run(entry.runId, entry.lastDay)}
                      >
                        <LabIcon labId={entry.labId} size={13} isDark={isDark} />
                        <span class="re-city-copy">
                          <span class="re-city-id">{entry.runId}</span>
                          <span class="re-city-model">
                            {entry.modelShort}
                            {entry.framing === "contrib" ? " · cooperative" : ""}
                          </span>
                        </span>
                      </button>
                    </td>
                    <td class="re-mono is-right">{entry.agents}</td>
                    <td>
                      <span class="re-regime-stamp">
                        <span class={`re-swatch ${meta.swatchClass}`} aria-hidden="true" />
                        <span>{meta.shortLabel}</span>
                      </span>
                    </td>
                    <td class="re-mono is-right">{fmtStat(entry.d100Score)}</td>
                    <td class="re-mono is-right">
                      <span>{fmtStat(entry.lastScore)}</span>
                      {entry.lastDay < 400 && (
                        <span class="re-day-sub">D{entry.lastDay}</span>
                      )}
                    </td>
                    <td class={"re-mono re-mult is-right" + (entry.regime === "accelerating" ? " is-accel" : "")}>
                      {formatRegimeMultiple(entry.multiple)}
                    </td>
                    <td class={"re-mono is-right" + (entry.accelRatio === null ? " is-muted" : "")}>
                      {formatAccelRatio(entry.accelRatio, entry.stallVerified)}
                    </td>
                    <td class="is-right">
                      <button
                        type="button"
                        class="re-open-act2"
                        aria-label={`Open ${entry.runId} in Act II`}
                        onClick={() => onOpenAct2Run(entry.runId, entry.lastDay)}
                      >
                        Act II →
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
