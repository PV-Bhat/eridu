/**
 * Achievements Folio Page (`ui/achievements/achievements-page.tsx`).
 * Sprint 8 Track C — §III-D (Wonders 3D gallery + log track, Harbor 7 stages, Civic works).
 *
 * Strictly adheres to Law 1–Law 6:
 *   - Mounted inside shared `FolioFrame` on `--bg` / `--surface`
 *   - Lazy idle 3D renders via `renderMonumentPortrait` (zero FPS stutter)
 *   - Built sunlit 3D vs Locked matte stone + in-plate "Preview model" toggle
 *   - Honest 3D placement gate notes when score-unlocked but not standing
 *   - Harbor stages show real stage names/thresholds without stand-in images
 */

import { useEffect, useMemo, useState } from "preact/hooks";
import type { ResearchDayFrame } from "../../types";
import { formatArchivalTitle } from "../citizen-metrics";
import { FolioFrame, formatQty, formatScore, plural, type FolioPage } from "../kit";
import { getCachedMonumentPortrait, renderMonumentPortrait } from "../live-3d-portrait";
import {
  HARBOR_STAGES,
  WONDERS,
  harborTradeStageFromCount,
  resolveUnlockedWonders,
  resolveWonderReachedDay,
  type PlacedWonderInfo,
  type WonderKey,
} from "./milestones";
import "./achievements.css";

export interface AchievementsPageProps {
  frame: ResearchDayFrame;
  timeline?: ReadonlyArray<{ day: number; score: number }>;
  placedWonders: readonly PlacedWonderInfo[];
  onChangeFolioPage: (page: FolioPage) => void;
  onClose: () => void;
  onLocateWorldPos?: (pos: readonly [number, number, number], radius?: number) => void;
  onOpenCitadel?: () => void;
}

function readActiveTheme(): "light" | "dark" {
  if (typeof document === "undefined") return "light";
  const attr =
    document.documentElement.getAttribute("data-theme") ??
    document.querySelector(".obs-shell")?.getAttribute("data-theme");
  return attr === "dark" ? "dark" : "light";
}

function logTrackPercent(score: number): number {
  const minLog = 3; // 1K = 10^3
  const maxLog = 10; // 10B = 10^10
  if (!Number.isFinite(score) || score <= 0) return 0;
  const lv = Math.log10(Math.max(1, score));
  if (lv <= minLog) return Math.max(0, (lv / minLog) * 4);
  return Math.max(0, Math.min(100, ((lv - minLog) / (maxLog - minLog)) * 100));
}

function civicDisplayName(raw: string): string {
  const clean = raw.trim().toLowerCase();
  if (clean === "church") return "Basilica";
  if (clean === "great house") return "Great house";
  if (clean === "town hall") return "Town hall";
  return formatArchivalTitle(raw);
}

function LockGlyph() {
  return (
    <svg
      viewBox="0 0 16 16"
      width="13"
      height="13"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <rect x="3.5" y="7.5" width="9" height="6.5" rx="1.2" />
      <path d="M5.5 7.5V5.2a2.5 2.5 0 0 1 5 0v2.3" />
    </svg>
  );
}

export function AchievementsPage({
  frame,
  timeline,
  placedWonders,
  onChangeFolioPage,
  onClose,
  onLocateWorldPos,
  onOpenCitadel,
}: AchievementsPageProps) {
  const [theme, setTheme] = useState<"light" | "dark">(() => readActiveTheme());
  const [previewKeys, setPreviewKeys] = useState<ReadonlySet<WonderKey>>(() => new Set());
  const [portraits, setPortraits] = useState<Record<string, string | null>>(() => {
    const t = readActiveTheme();
    const initial: Record<string, string | null> = {};
    for (const w of WONDERS) {
      for (const st of ["built", "locked"] as const) {
        const hit = getCachedMonumentPortrait(w.key, st, t);
        if (hit !== undefined) initial[`${w.key}:${st}:${t}`] = hit;
      }
    }
    return initial;
  });

  // Track theme switches cleanly so locked stone silhouettes match Parchment / Nocturnal Folio
  useEffect(() => {
    if (typeof document === "undefined" || typeof MutationObserver === "undefined") return;
    const sync = () => setTheme(readActiveTheme());
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const shell = document.querySelector(".obs-shell");
    if (shell) obs.observe(shell, { attributes: true, attributeFilter: ["data-theme"] });
    return () => obs.disconnect();
  }, []);

  const score = Number.isFinite(frame.score) ? Math.max(0, frame.score) : 0;
  const unlockedWonders = useMemo(() => resolveUnlockedWonders(score), [score]);
  const unlockedSet = useMemo(() => new Set(unlockedWonders.map((w) => w.key)), [unlockedWonders]);
  const placedMap = useMemo(() => {
    const m = new Map<WonderKey, PlacedWonderInfo>();
    for (const p of placedWonders) m.set(p.key, p);
    return m;
  }, [placedWonders]);

  // Queue ONE monument render per idle slice so FPS stays locked at 60 while plates populate
  useEffect(() => {
    let cancelled = false;
    const queue: Array<{ key: WonderKey; state: "built" | "locked"; id: string }> = [];
    for (const w of WONDERS) {
      const desiredState: "built" | "locked" =
        unlockedSet.has(w.key) || previewKeys.has(w.key) ? "built" : "locked";
      const id = `${w.key}:${desiredState}:${theme}`;
      const cached = getCachedMonumentPortrait(w.key, desiredState, theme);
      if (cached !== undefined) {
        if (portraits[id] === undefined) {
          setPortraits((prev) => (prev[id] !== undefined ? prev : { ...prev, [id]: cached }));
        }
        continue;
      }
      queue.push({ key: w.key, state: desiredState, id });
    }
    if (queue.length === 0) return;

    const rIC =
      typeof window !== "undefined" &&
      typeof (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback === "function"
        ? (cb: () => void) =>
            (window as unknown as { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback(cb, { timeout: 220 })
        : (cb: () => void) => globalThis.setTimeout(cb, 48) as unknown as number;
    const cIC =
      typeof window !== "undefined" &&
      typeof (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback === "function"
        ? (id: number) =>
            (window as unknown as { cancelIdleCallback: (id: number) => void }).cancelIdleCallback(id)
        : (id: number) => globalThis.clearTimeout(id as unknown as ReturnType<typeof setTimeout>);

    let handle: number | null = null;
    let idx = 0;

    const step = () => {
      if (cancelled || idx >= queue.length) return;
      const item = queue[idx++]!;
      const url = renderMonumentPortrait(item.key, item.state, theme);
      if (!cancelled) {
        setPortraits((prev) => (prev[item.id] === url ? prev : { ...prev, [item.id]: url }));
        if (idx < queue.length) handle = rIC(step);
      }
    };

    handle = rIC(step);
    return () => {
      cancelled = true;
      if (handle != null) cIC(handle);
    };
  }, [unlockedSet, previewKeys, theme]);

  const togglePreview = (key: WonderKey) => {
    setPreviewKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // Harbor stage estimate matching `scene.ts:6448-6450` (honestly prefixed "about" when estimated)
  const harborSummary = useMemo(() => {
    let loadsToday = 0;
    for (const c of frame.carts ?? []) {
      if (c.toKind === "harbor" || c.fromSeat === "harbor") loadsToday += 1;
    }
    const isEstimated = frame.day > 1;
    const estCumulative =
      frame.day >= 20
        ? Math.round(loadsToday * frame.day * 0.45)
        : loadsToday * Math.max(1, frame.day);
    const stage = harborTradeStageFromCount(estCumulative);
    return { loadsToday, estCumulative, isEstimated, stage };
  }, [frame.carts, frame.day]);

  // Civic works rows grouped by canonical name
  const civicRows = useMemo(() => {
    const builtCounts = new Map<string, number>();
    for (const raw of frame.castle.monumentsBuilt ?? []) {
      const name = civicDisplayName(raw);
      builtCounts.set(name, (builtCounts.get(name) ?? 0) + 1);
    }
    const progCounts = new Map<string, number>();
    for (const raw of frame.castle.monumentsInProgress ?? []) {
      const name = civicDisplayName(raw);
      progCounts.set(name, (progCounts.get(name) ?? 0) + 1);
    }
    const names = new Set([...builtCounts.keys(), ...progCounts.keys()]);
    return [...names]
      .map((name) => ({
        name,
        built: builtCounts.get(name) ?? 0,
        inProgress: progCounts.get(name) ?? 0,
      }))
      .sort((a, b) => b.built - a.built || b.inProgress - a.inProgress || a.name.localeCompare(b.name));
  }, [frame.castle.monumentsBuilt, frame.castle.monumentsInProgress]);

  const totalCivicBuilt = frame.castle.monumentsBuilt?.length ?? 0;
  const uniqueCivicBuiltTypes = useMemo(() => {
    const s = new Set((frame.castle.monumentsBuilt ?? []).map(civicDisplayName));
    return s.size;
  }, [frame.castle.monumentsBuilt]);

  const nowPct = logTrackPercent(score);

  return (
    <FolioFrame
      activePage="achievements"
      onChangePage={onChangeFolioPage}
      onClose={onClose}
      headerRight={
        <span class="ach-head-meta">
          Day <strong>{frame.day}</strong> · Score <strong>{formatScore(score)}</strong>
        </span>
      }
    >
      <div class="ach-sheet">
        {/* Band 1: Order-of-Magnitude Wonders */}
        <section class="ach-band" aria-label="Wonders unlocked by city score">
          <div class="ach-band-head">
            <div class="ach-band-title-wrap">
              <h2 class="ach-band-title">Wonders</h2>
              <span class="ach-band-sub">Unlocked by city score</span>
            </div>
            <span class="ach-band-count">
              {unlockedWonders.length} of {WONDERS.length}
            </span>
          </div>

          <div
            class="ach-ladder"
            role="img"
            aria-label={`Wonder score ladder: ${unlockedWonders.length} of ${WONDERS.length} unlocked at score ${formatScore(score)}`}
          >
            <div class="ach-ladder-rail">
              <div class="ach-ladder-fill" style={`width:${nowPct.toFixed(2)}%`} />
              {WONDERS.map((w, idx) => {
                const pct = (idx / Math.max(1, WONDERS.length - 1)) * 100;
                const unlocked = unlockedSet.has(w.key);
                return (
                  <div
                    key={w.key}
                    class={`ach-ladder-stop${unlocked ? " is-unlocked" : ""}`}
                    style={`left:${pct.toFixed(2)}%`}
                    title={`${w.name} · ${w.shortThreshold} score`}
                  >
                    <span class="ach-ladder-dot" />
                    <span class="ach-ladder-stop-lbl">{w.shortThreshold}</span>
                  </div>
                );
              })}
              <div class="ach-ladder-now" style={`left:${nowPct.toFixed(2)}%`}>
                <span class="ach-ladder-now-tri" />
              </div>
            </div>
          </div>

          <div class="ach-wonders-grid">
            {WONDERS.map((w) => {
              const unlocked = unlockedSet.has(w.key);
              const isPreviewing = !unlocked && previewKeys.has(w.key);
              const renderState: "built" | "locked" = unlocked || isPreviewing ? "built" : "locked";
              const imgId = `${w.key}:${renderState}:${theme}`;
              const imgUrl = portraits[imgId];
              const placed = placedMap.get(w.key);
              const reachedDay = unlocked ? resolveWonderReachedDay(w.threshold, timeline) : null;
              const gap = Math.max(0, w.threshold - score);
              const pct = Math.max(0, Math.min(100, (score / Math.max(1, w.threshold)) * 100));

              return (
                <article
                  key={w.key}
                  class={`ach-plate${unlocked ? " is-unlocked" : " is-locked"}`}
                  data-wonder-key={w.key}
                  data-wonder-state={unlocked ? "unlocked" : isPreviewing ? "preview" : "locked"}
                >
                  <div class="ach-plate-stage">
                    {imgUrl ? (
                      <img
                        class="ach-plate-img"
                        src={imgUrl}
                        alt={`${w.name} 3D model${renderState === "locked" ? " (locked stone study)" : ""}`}
                        loading="lazy"
                      />
                    ) : (
                      <span class="ach-plate-placeholder">
                        {imgUrl === null ? w.romanClass : "Rendering 3D model…"}
                      </span>
                    )}
                    {!unlocked && !isPreviewing && (
                      <span class="ach-plate-lock" title="Locked">
                        <LockGlyph />
                      </span>
                    )}
                    {isPreviewing && <span class="ach-plate-preview-tag">Preview</span>}
                  </div>

                  <div class="ach-plate-body">
                    <div class="ach-plate-head">
                      <h3 class="ach-plate-name">{w.name}</h3>
                      <span class="ach-plate-thresh">{w.shortThreshold}</span>
                    </div>

                    {unlocked ? (
                      <>
                        <p class="ach-plate-meta">
                          {reachedDay != null ? (
                            <>
                              <span class="ui-mono">{w.shortThreshold}</span> score · reached day{" "}
                              <span class="ui-mono">{reachedDay}</span>
                            </>
                          ) : (
                            <>Reached · day not recorded</>
                          )}
                        </p>
                        {!placed && w.placementGateLabel && (
                          <p class="ach-plate-gate">{w.placementGateLabel}</p>
                        )}
                      </>
                    ) : (
                      <>
                        <p class="ach-plate-meta">
                          Needs <span class="ui-mono">{w.shortThreshold}</span> score
                        </p>
                        <p class="ach-plate-meta">
                          Now <span class="ui-mono">{formatScore(score)}</span> ·{" "}
                          <span class="ui-mono">{formatScore(gap)}</span> to go
                        </p>
                        <div class="ach-bar" aria-hidden="true">
                          <div class="ach-bar-fill" style={`width:${pct.toFixed(1)}%`} />
                        </div>
                      </>
                    )}

                    <div class="ach-plate-actions">
                      {unlocked ? (
                        placed && onLocateWorldPos ? (
                          <button
                            type="button"
                            class="ui-btn ui-btn--outline ui-btn--xs"
                            onClick={() => onLocateWorldPos(placed.worldPos, 28)}
                          >
                            Locate
                          </button>
                        ) : (
                          <span class="ach-plate-meta">
                            {placed ? "Standing in city" : "Score milestone met"}
                          </span>
                        )
                      ) : (
                        <button
                          type="button"
                          class="ui-btn ui-btn--ghost ui-btn--xs"
                          aria-pressed={isPreviewing}
                          onClick={() => togglePreview(w.key)}
                        >
                          {isPreviewing ? "Hide preview" : "Preview model"}
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* Band 2: Harbor Progression (7 stages, honest typographic plates) */}
        <section class="ach-band" aria-label="Harbor stages grown by cargo landed">
          <div class="ach-band-head">
            <div class="ach-band-title-wrap">
              <h2 class="ach-band-title">Harbor</h2>
              <span class="ach-band-sub">
                Grown by cargo loads landed ·{" "}
                {harborSummary.isEstimated ? "about " : ""}
                <span class="ui-mono">{formatQty(harborSummary.estCumulative)}</span> loads
              </span>
            </div>
            <span class="ach-band-count">Stage {harborSummary.stage} of 6</span>
          </div>

          <div class="ach-harbor-grid">
            {HARBOR_STAGES.map((st) => {
              const reached = st.stage <= harborSummary.stage;
              const isCurrent = st.stage === harborSummary.stage;
              const remaining = Math.max(0, st.threshold - harborSummary.estCumulative);
              const pct =
                st.threshold <= 0
                  ? 100
                  : Math.max(0, Math.min(100, (harborSummary.estCumulative / st.threshold) * 100));
              return (
                <article
                  key={st.key}
                  class={`ach-harbor-plate${isCurrent ? " is-current" : reached ? " is-unlocked" : " is-locked"}`}
                  data-harbor-stage={st.stage}
                >
                  <div class="ach-harbor-stage">
                    <span>Stage {st.stage}</span>
                    <span>{isCurrent ? "Current" : reached ? "Reached" : "Locked"}</span>
                  </div>
                  <h3 class="ach-harbor-name">{st.name}</h3>
                  <p class="ach-harbor-req">
                    {st.threshold === 0
                      ? "Founding basin"
                      : `${plural(st.threshold, "cargo load")} landed`}
                  </p>
                  {!reached && (
                    <>
                      <p class="ach-harbor-req">
                        {harborSummary.isEstimated ? "About " : ""}
                        <span class="ui-mono">{formatQty(remaining)}</span> to go
                      </p>
                      <div class="ach-bar" aria-hidden="true">
                        <div class="ach-bar-fill" style={`width:${pct.toFixed(1)}%`} />
                      </div>
                    </>
                  )}
                </article>
              );
            })}
          </div>
        </section>

        {/* Band 3: Civic works built by contributions */}
        <section class="ach-band" aria-label="Civic works built by contributions">
          <div class="ach-band-head">
            <div class="ach-band-title-wrap">
              <h2 class="ach-band-title">Civic works</h2>
              <span class="ach-band-sub">Built by governor contributions</span>
            </div>
            <span class="ach-band-count">
              {totalCivicBuilt} built · {plural(uniqueCivicBuiltTypes, "type")}
            </span>
          </div>

          {civicRows.length === 0 ? (
            <p class="ach-empty">No civic works recorded on day {frame.day}.</p>
          ) : (
            <div class="ach-civic-list" role="table" aria-label="Recorded civic works">
              <div class="ach-civic-row ach-civic-head" role="row">
                <span role="columnheader">Work</span>
                <span role="columnheader">Count</span>
                <span role="columnheader">First completed</span>
                <span role="columnheader" aria-label="Actions" />
              </div>
              {civicRows.map((row) => (
                <div key={row.name} class="ach-civic-row" role="row">
                  <span class="ach-civic-name" role="cell">
                    {row.name}
                  </span>
                  <span class="ach-civic-count" role="cell">
                    {row.built > 0 ? `×${row.built}` : "—"}
                    {row.inProgress > 0 ? ` (+${row.inProgress})` : ""}
                  </span>
                  <span class="ach-civic-day" role="cell">
                    {row.built > 0 ? "Day not recorded" : "In progress"}
                  </span>
                  <span class="ach-civic-actions" role="cell">
                    {onOpenCitadel && (
                      <button
                        type="button"
                        class="ui-btn ui-btn--ghost ui-btn--xs"
                        onClick={() => {
                          onClose();
                          onOpenCitadel();
                        }}
                      >
                        Contributors
                      </button>
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </FolioFrame>
  );
}
