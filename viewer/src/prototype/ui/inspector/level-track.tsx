// Extracted from prototype/index.tsx in Sprint 8 Phase 0 (pure move).
import { ClassicTempleIcon } from "../../run-funnel";
import { BUILDING_LEVEL_MILESTONES, MAX_BUILDING_LEVEL, type ArchitecturalStyleId, type BuildingRole } from "../../types";

export const ROLE_LEVEL_FALLBACK: Readonly<Record<BuildingRole, { maxStories: number; title: string }>> = {
  "guild hall": { maxStories: 10, title: "Grand Civic Guild Hall" },
  "great house": { maxStories: 9, title: "Grand Terrace Manor" },
  house: { maxStories: 9, title: "Courtyard Residence" },
  kiln: { maxStories: 6, title: "Terracotta Brickworks" },
  bakery: { maxStories: 6, title: "Grand Hearth Bakery" },
  weavery: { maxStories: 6, title: "Linen & Dye Weavery" },
  joinery: { maxStories: 6, title: "Cedar Timber Joinery" },
  winery: { maxStories: 6, title: "Amphora Terrace Winery" },
  farm: { maxStories: 4, title: "Irrigated Grain Farmstead" },
  "flax field": { maxStories: 4, title: "Canal-Fed Flax Estate" },
  "clay pit": { maxStories: 4, title: "Stepped Clay Quarry" },
  woodlot: { maxStories: 4, title: "Cedar Grove Woodlot" },
};

/** Miniature progressive Classic ERiDU building silhouette (L1 hut -> L10 stepped mid-rise) for visual goal-gradient steppers. */
export function LevelSilhouetteGlyph({ level }: { level: number }) {
  const lvl = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(level)));
  const totalH = Math.round(5 + ((lvl - 1) / Math.max(1, MAX_BUILDING_LEVEL - 1)) * 16); // 5px -> 21px
  const baseY = 23;
  const topY = baseY - totalH;
  const hasSetback = lvl >= 6;
  const hasCrown = lvl >= 8;
  const midY = Math.round(baseY - totalH * 0.56);
  return (
    <svg viewBox="0 0 18 24" width="16" height="22" aria-hidden="true" class="obs-lvl-sil-svg">
      {hasSetback ? (
        <>
          <rect x="2.5" y={midY} width="13" height={baseY - midY} rx="0.8" fill="currentColor" opacity="0.88" />
          <rect x="4.5" y={topY + (hasCrown ? 3 : 0)} width="9" height={Math.max(2, midY - topY - (hasCrown ? 3 : 0) + 0.5)} rx="0.7" fill="currentColor" />
          {hasCrown && <path d={`M6.5 ${topY + 3.2} L9 ${topY} L11.5 ${topY + 3.2} Z`} fill="currentColor" />}
        </>
      ) : (
        <>
          <rect x={lvl >= 4 ? "3.2" : "4"} y={topY + (lvl >= 4 ? 1.5 : 0)} width={lvl >= 4 ? "11.6" : "10"} height={Math.max(3, totalH - (lvl >= 4 ? 1.5 : 0))} rx="0.8" fill="currentColor" />
          {lvl >= 4 && <rect x="6" y={topY} width="6" height="2" rx="0.5" fill="currentColor" />}
        </>
      )}
    </svg>
  );
}

/** Goal-Gradient & Zeigarnik 10-Step Building Level Progression Bar (L1 -> L10) with Role-Accurate Floors, Era tag & honest unlock reason. */
export function LevelProgressionTrack({
  level,
  role,
  stories,
  maxStories,
  roleTierTitle,
  levelReason,
  nextMilestone,
  isPreview = false,
  heading = "Level Progression",
  customTitle,
  compact = false,
  onPreviewLevel,
}: {
  level: number;
  styleId?: ArchitecturalStyleId;
  role?: BuildingRole;
  stories?: number;
  maxStories?: number;
  roleTierTitle?: string;
  levelReason?: string;
  nextMilestone?: string;
  isPreview?: boolean;
  heading?: string;
  customTitle?: string;
  compact?: boolean;
  onPreviewLevel?: (lvl: number) => void;
}) {
  const clamped = Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(level)));
  const cur = BUILDING_LEVEL_MILESTONES[clamped - 1] ?? BUILDING_LEVEL_MILESTONES[0]!;
  const next = clamped < MAX_BUILDING_LEVEL ? BUILDING_LEVEL_MILESTONES[clamped] ?? null : null;
  const isApex = clamped >= MAX_BUILDING_LEVEL;
  const roleFb = role ? ROLE_LEVEL_FALLBACK[role] : undefined;
  const resolvedMaxStories = maxStories ?? roleFb?.maxStories ?? MAX_BUILDING_LEVEL;
  const resolvedStories =
    stories != null && Number.isFinite(stories)
      ? Math.max(1, Math.min(resolvedMaxStories, Math.round(stories)))
      : roleFb
        ? Math.max(
            1,
            Math.min(
              resolvedMaxStories,
              Math.round(1 + ((clamped - 1) / Math.max(1, MAX_BUILDING_LEVEL - 1)) * (resolvedMaxStories - 1)),
            ),
          )
        : Math.min(resolvedMaxStories, cur.stories);
  const resolvedTitle =
    customTitle ??
    (roleTierTitle
      ? `${roleTierTitle}${isApex ? ` (Tier ${MAX_BUILDING_LEVEL})` : ""}`
      : roleFb
        ? `${roleFb.title}${isApex ? ` (Tier ${MAX_BUILDING_LEVEL})` : ""}`
        : cur.title);

  return (
    <div class={`obs-lvl-prog${compact ? " is-compact" : ""}${isApex ? " is-apex" : ""}`} style="--style-accent:var(--dawn-ink)">
      <div class="obs-lvl-prog-head">
        <div class="obs-lvl-prog-left">
          <span class="obs-lvl-era-pill">
            <i class="obs-lvl-era-dot" aria-hidden="true" />
            {cur.eraTag}
          </span>
          <b class="obs-lvl-num">L{clamped}</b>
          <span class="obs-lvl-floors">
            {resolvedStories} / {resolvedMaxStories} {resolvedMaxStories === 1 ? "floor" : "floors"}
          </span>
          {isPreview && <span class="obs-lvl-preview-tag">Preview</span>}
        </div>
        <span class="obs-lvl-style-chip" title="Handcrafted Classic ERiDU Mediterranean-Mesopotamian Architecture">
          <ClassicTempleIcon size={13} className="obs-lvl-style-ico" />
          <span>Classic Eridu</span>
        </span>
      </div>

      <div class="obs-lvl-steps" role="meter" aria-label={`${heading}: Level ${clamped} of ${MAX_BUILDING_LEVEL}`} aria-valuemin={1} aria-valuemax={MAX_BUILDING_LEVEL} aria-valuenow={clamped}>
        {BUILDING_LEVEL_MILESTONES.map((m) => {
          const achieved = m.level <= clamped;
          const isCur = m.level === clamped;
          const cls = `obs-lvl-seg-btn${achieved ? " is-done" : ""}${isCur ? " is-current" : ""}`;
          return onPreviewLevel ? (
            <button
              key={m.level}
              type="button"
              class={cls}
              onClick={() => onPreviewLevel(m.level)}
              title={`Preview L${m.level}: ${m.title} — ${m.visualUnlock}`}
              aria-label={`Preview Level ${m.level}: ${m.title}`}
            >
              <span>{m.level}</span>
            </button>
          ) : (
            <span key={m.level} class={cls} title={`L${m.level}: ${m.title}`}>
              <span>{m.level}</span>
            </span>
          );
        })}
      </div>

      <div class="obs-lvl-current">
        <b>{resolvedTitle}</b>
        <small>{cur.visualUnlock} · <em>{cur.throughputNote}</em></small>
        {levelReason && <small class="obs-lvl-reason"><b>Why this level:</b> {levelReason}</small>}
      </div>

      {next ? (
        <div class="obs-lvl-next">
          <div class="obs-lvl-next-copy">
            <span class="obs-lvl-next-kicker">Next Unlock</span>
            <span>
              {nextMilestone ? (
                <><b>L{next.level}</b> — {nextMilestone}</>
              ) : (
                <><b>L{next.level} {next.title}</b> — {next.visualUnlock}</>
              )}
            </span>
          </div>
          {onPreviewLevel && (
            <button
              type="button"
              class="obs-lvl-next-btn"
              onClick={() => onPreviewLevel(next.level)}
              title={`Preview city at Level ${next.level}`}
            >
              Preview L{next.level}
            </button>
          )}
        </div>
      ) : (
        <div class="obs-lvl-apex-banner">
          <span>Apex {resolvedMaxStories}-floor tier reached</span>
          <small>Tier {MAX_BUILDING_LEVEL} of {MAX_BUILDING_LEVEL}</small>
        </div>
      )}
    </div>
  );
}

