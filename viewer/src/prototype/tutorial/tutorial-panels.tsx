import { useMemo } from "preact/hooks";
import { GoodIcon, GOOD_LABELS, type GoodId } from "../assets/icons/goods-icons";
import { millions, type Scores } from "../platform/score-series";
import { resolvePublicUrl } from "../run-adapter";
import type { MysteryCase, MysteryId, ResourceChainBadge } from "./tutorial-machine";
import type { chooseRule } from "./tutorial-data";

export function ResourceChainStrip({ chains }: { chains: readonly ResourceChainBadge[] }) {
  return (
    <div class="tour-chains" aria-label="Resource flow diagram">
      {chains.map((c) => (
        <div class="tour-chain-pill" key={c.caption}>
          <GoodIcon good={c.from} size={24} />
          <span class="tour-chain-arrow" aria-hidden="true">
            →
          </span>
          {c.to === "workers" ? (
            <span class="tour-worker-badge" aria-hidden="true">
              W
            </span>
          ) : (
            <GoodIcon good={c.to as GoodId} size={24} />
          )}
          <div class="tour-chain-copy">
            <strong>
              {GOOD_LABELS[c.from]} → {c.to === "workers" ? "Workers" : GOOD_LABELS[c.to as GoodId]}
            </strong>
            <span>{c.caption}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

function summarizeRulePlainEnglish(text: string): string {
  const lower = text.toLowerCase();
  if (lower.includes("harbor") && lower.includes("sell")) {
    return "Plain English: Automatically sells surplus goods at the Harbor while the AI sleeps.";
  }
  if (lower.includes("take") || lower.includes("give") || lower.includes("offer") || lower.includes("deliver")) {
    return "Plain English: Automatically trades spare goods with neighbors while the AI sleeps.";
  }
  if (lower.includes("priority")) {
    return "Plain English: Automatically shifts workers to the workshops that need them most each morning.";
  }
  if (lower.includes("build") || lower.includes("place") || lower.includes("upgrade")) {
    return "Plain English: Automatically constructs and upgrades buildings while the AI stays asleep.";
  }
  return "Plain English: Runs automatically every morning with zero AI calls.";
}

export function LiveAutopilotRuleCard({ rule }: { rule: NonNullable<ReturnType<typeof chooseRule>> }) {
  return (
    <div class="mystery-rule-card">
      <div class="mystery-rule-head">
        <span>Real rule written by {rule.author}</span>
        <b>Fired {rule.fired}x on Day 45</b>
      </div>
      <div class="mystery-rule-tldr">{summarizeRulePlainEnglish(rule.text)}</div>
      <blockquote>“{rule.text}”</blockquote>
    </div>
  );
}

export function TwinOvertakeScrubber({
  winner,
  twin,
  day,
  onScrub,
}: {
  winner: Scores;
  twin?: Scores;
  day: number;
  onScrub: (d: number) => void;
}) {
  const { winPoints, twinPoints, crossX, curX, curY } = useMemo(() => {
    const maxScore = Math.max(winner.d400Score, twin?.d400Score ?? 1);
    const sx = (d: number) => 6 + ((d - 100) / 300) * 340;
    const sy = (s: number) => 78 - (68 * s) / maxScore;
    const winPts = winner.scores.map((s, i) => `${sx(100 + i).toFixed(1)},${sy(s).toFixed(1)}`).join(" ");
    const twinPts = twin
      ? twin.scores.map((s, i) => `${sx(100 + i).toFixed(1)},${sy(s).toFixed(1)}`).join(" ")
      : "";
    const idx = Math.max(0, Math.min(300, day - 100));
    return {
      winPoints: winPts,
      twinPoints: twinPts,
      crossX: sx(167),
      curX: sx(day),
      curY: sy(winner.scores[idx] ?? winner.d400Score),
    };
  }, [winner, twin, day]);

  const idx = Math.max(0, Math.min(300, day - 100));
  const curWin = winner.scores[idx] ?? winner.d400Score;
  const curTwin = twin?.scores[idx];

  return (
    <div class="mystery-curve">
      <div class="mystery-curve-head">
        <span>
          Day <b>{day}</b> {day >= 167 ? "(Lead taken!)" : "(Trailing twin)"}
        </span>
        <output>
          This city: <b>{millions(curWin)}</b>
          {curTwin != null && <small> · Twin: {millions(curTwin)}</small>}
        </output>
      </div>
      <svg viewBox="0 0 352 86" aria-label="Twin cities score comparison from Day 100 to Day 400">
        <line x1={crossX} y1="6" x2={crossX} y2="80" stroke="var(--dawn-orange)" strokeDasharray="3 3" opacity="0.7" />
        <text x={crossX + 4} y="16" fontSize="9" fill="var(--dawn-orange)" fontFamily="var(--lab-mono)">
          D167 overtake
        </text>
        {twinPoints && (
          <polyline points={twinPoints} fill="none" stroke="currentColor" opacity="0.42" strokeWidth="2" />
        )}
        <polyline points={winPoints} fill="none" stroke="var(--dawn-orange)" strokeWidth="2.8" />
        <circle cx={curX} cy={curY} r="4.5" fill="var(--dawn-orange)" />
      </svg>
      <input
        type="range"
        min="100"
        max="400"
        value={day}
        aria-label="Scrub days after lights out"
        data-testid="tutorial-day-slider"
        onInput={(e) => onScrub(+e.currentTarget.value)}
      />
      <div class="mystery-curve-foot">
        <small>Day 100 (AI unplugged)</small>
        <small>Day 167 overtake</small>
        <small>Day 400 (851.7M)</small>
      </div>
    </div>
  );
}

export function MysteryCardGrid({
  mysteries,
  solved,
  onPick,
}: {
  mysteries: readonly MysteryCase[];
  solved: readonly MysteryId[];
  onPick: (id: MysteryId) => void;
}) {
  return (
    <div class="mystery-grid" data-testid="mystery-picker-grid">
      {mysteries.map((m) => {
        const isSolved = solved.includes(m.id);
        return (
          <button
            key={m.id}
            type="button"
            class="mystery-card"
            data-mystery={m.id}
            data-solved={isSolved}
            onClick={() => onPick(m.id)}
          >
            <div class="mystery-art">
              <img src={resolvePublicUrl(m.imageUrl)} alt="" loading="lazy" />
              <span class="mystery-badge">{isSolved ? "Explored ✓" : m.badge}</span>
            </div>
            <div class="mystery-copy">
              <h3>{m.title}</h3>
              <p>{m.hook}</p>
              <span class="mystery-cta">Investigate in 3D →</span>
            </div>
          </button>
        );
      })}
    </div>
  );
}
