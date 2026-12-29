import { useState } from "preact/hooks";
import { GUIDE_COPY } from "../copy";
import {
  EXPLORER_HOTSPOTS,
  EXPLORER_LENSES,
  EXPLORER_SHORTCUTS,
  SAMPLE_TRAJECTORY,
  interpolateTrajectory,
} from "../facts";
import { Beat } from "../parts/Beat";
import { ClockDial } from "../parts/ClockDial";
import { Curtain } from "../parts/Curtain";

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 100_000_000 ? 0 : 1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(n);
}

export function ExplorerChapter({
  openDisclosure,
  toggleDisclosure,
}: {
  openDisclosure: string | null;
  toggleDisclosure: (id: string) => void;
}) {
  const [rightLensIdx, setRightLensIdx] = useState(4); // Trade corridors by default for dramatic City vs Trade split
  const [day, setDay] = useState(100);
  const [frac, setFrac] = useState(0.52);
  const [spotId, setSpotId] = useState<"citadel" | "cart" | "walker" | "district">("citadel");

  const leftLens = EXPLORER_LENSES[0]!; // City
  const rightLens = EXPLORER_LENSES[rightLensIdx] ?? EXPLORER_LENSES[4]!;
  const score = interpolateTrajectory(day);
  const actLabel = day <= 100 ? "Act I · Agents Playing" : "Act II · Only Policies & Signals Remain";
  const spot = EXPLORER_HOTSPOTS.find((h) => h.id === spotId) ?? EXPLORER_HOTSPOTS[0]!;

  // Subtle daylight grade for 6B plate preview based on 24h intraday clock fraction
  const hour = Math.floor(frac * 24);
  const plateFilter =
    hour < 6
      ? "brightness(0.56) contrast(1.12) saturate(0.86) hue-rotate(-14deg)"
      : hour < 12
        ? "brightness(0.95) saturate(1.06) sepia(0.10)"
        : hour < 18
          ? "brightness(1.02) saturate(1.0)"
          : "brightness(0.84) saturate(1.18) sepia(0.22)";

  // Production Graph SVG geometry (exact log10 scale from D1=120 to D400=851.7M — zero artificial floor)
  const minLog = Math.log10(100);
  const maxLog = Math.log10(900_000_000);
  const pointXY = (d: number, s: number) => {
    const x = 16 + ((d - 1) / 399) * 528;
    const y = 116 - ((Math.log10(Math.max(100, s)) - minLog) / (maxLog - minLog)) * 96;
    return [x, Math.max(14, Math.min(116, y))] as const;
  };
  const polyPoints = SAMPLE_TRAJECTORY.map((pt) => {
    const [x, y] = pointXY(pt.day, pt.score);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(" ");
  const [curX, curY] = pointXY(day, score);
  const [d100X] = pointXY(100, 11_050_909);

  return (
    <Beat
      id="explorer"
      num="06 / HANDS-ON TUTORIAL"
      headline={GUIDE_COPY.explorer.title}
      serifHeadline
      lead={GUIDE_COPY.explorer.lead}
      disclosureLabel="Keyboard & camera shortcuts"
      disclosureOpen={openDisclosure === "shortcuts"}
      onToggleDisclosure={() => toggleDisclosure("shortcuts")}
      disclosureContent={
        <div class="g-shortcuts-grid">
          {EXPLORER_SHORTCUTS.map((col) => (
            <div class="g-shortcuts-col" key={col.group}>
              <h5>{col.group}</h5>
              <ul>
                {col.items.map((it) => (
                  <li key={it.keys}>
                    <kbd>{it.keys}</kbd>
                    <span>{it.action}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      }
      controls={
        <a class="g-action-btn" href="./explore?run=astra-castle-n20-02&day=100&lens=city">
          {GUIDE_COPY.explorer.openCta} →
        </a>
      }
    >
      {/* 6A: 7-Lens Matched-Camera Curtain */}
      <div class="g-explorer-block" style={{ marginTop: 0 }}>
        <h3 class="g-explorer-subhead">{GUIDE_COPY.explorer.curtainTitle}</h3>
        <p class="g-explorer-subhint">{GUIDE_COPY.explorer.curtainHint}</p>
        <Curtain leftLens={leftLens} rightLens={rightLens} />
        <div class="guide-controls" style={{ marginTop: "14px" }}>
          <div class="g-seg" role="tablist" aria-label="Choose right-side Explorer lens">
            {EXPLORER_LENSES.slice(1).map((lens, offset) => {
              const idx = offset + 1;
              return (
                <button
                  key={lens.id}
                  type="button"
                  role="tab"
                  aria-selected={rightLensIdx === idx}
                  class="g-seg-btn"
                  data-active={rightLensIdx === idx ? "true" : undefined}
                  onClick={() => setRightLensIdx(idx)}
                >
                  {lens.key} {lens.label}
                </button>
              );
            })}
          </div>
        </div>
        <p class="guide-consequence" style={{ marginTop: "12px", minHeight: "2.2em" }}>
          <strong class="g-mono">{rightLens.key} · {rightLens.label}:</strong> {rightLens.sentence}
        </p>
      </div>

      {/* 6B: Time Deck + Synced Real Production Graph + Intraday Clock Dial */}
      <div class="g-explorer-block" style={{ paddingTop: "32px", borderTop: "1px solid var(--g-hairline)" }}>
        <h3 class="g-explorer-subhead">{GUIDE_COPY.explorer.timeTitle}</h3>
        <p class="g-explorer-subhint">{GUIDE_COPY.explorer.timeHint}</p>

        <div class="g-time-grid">
          <ClockDial
            day={day}
            frac={frac}
            onScrub={(d, f) => {
              setDay(d);
              setFrac(f);
            }}
          />

          <div>
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: "8px", marginBottom: "8px" }}>
              <span class="g-mono" style={{ fontSize: "13px", color: "var(--g-accent)", fontWeight: 500 }}>
                {actLabel}
              </span>
              <span class="g-mono" style={{ fontSize: "14px", fontWeight: 600 }}>
                Recorded score: {formatCompact(score)}
              </span>
            </div>

            <svg viewBox="0 0 560 132" width="100%" height="132" aria-label="Recorded score curve for astra-castle-n20-02 from Day 1 to Day 400">
              <line x1={d100X} y1="12" x2={d100X} y2="118" stroke="var(--g-hairline-strong)" stroke-dasharray="4 4" />
              <text x={d100X + 6} y="24" fill="var(--g-muted)" font-size="11" font-family="var(--g-mono)">
                Day 100 · AI off
              </text>
              <line x1="16" y1="118" x2="544" y2="118" stroke="var(--g-hairline)" />
              <polyline fill="none" stroke="var(--g-accent)" stroke-width="2.5" points={polyPoints} />
              <circle cx={curX} cy={curY} r="5.5" fill="var(--g-ink)" stroke="var(--g-paper)" stroke-width="2" />
            </svg>

            <input
              type="range"
              class="g-slider-input"
              min={1}
              max={400}
              step={1}
              value={day}
              aria-label="Timeline day scrubber"
              aria-valuetext={`Day ${day}, ${actLabel}, recorded score ${formatCompact(score)}`}
              onInput={(e) => setDay(Number((e.currentTarget as HTMLInputElement).value))}
            />
            <div style={{ position: "relative", height: "18px", fontSize: "11px", color: "var(--g-muted)" }} class="g-mono">
              <span style={{ position: "absolute", left: 0 }}>Day 1</span>
              <span style={{ position: "absolute", left: "24.8%", transform: "translateX(-50%)" }}>Day 100</span>
              <span style={{ position: "absolute", right: 0 }}>Day 400 (851.7M)</span>
            </div>
          </div>
        </div>

        <div style={{ marginTop: "12px", borderRadius: "6px", overflow: "hidden", border: "1px solid var(--g-hairline)", maxHeight: "200px" }}>
          <img
            src="./guide/lenses/lens-city.webp"
            alt="City daylight preview responding to intraday clock dial"
            style={{ width: "100%", height: "200px", objectFit: "cover", display: "block", filter: plateFilter, transition: "filter 0.18s linear" }}
            loading="lazy"
          />
        </div>
      </div>

      {/* 6C: Clickable City Inspector Preview */}
      <div class="g-explorer-block" style={{ paddingTop: "32px", borderTop: "1px solid var(--g-hairline)" }}>
        <h3 class="g-explorer-subhead">{GUIDE_COPY.explorer.inspectTitle}</h3>
        <p class="g-explorer-subhint">{GUIDE_COPY.explorer.inspectHint}</p>

        <div class="g-inspect-wrap">
          <div class="g-inspect-frame">
            <img src="./guide/lenses/lens-city.webp" alt="Interactive ERiDU Explorer city inspection map" loading="lazy" />
            {EXPLORER_HOTSPOTS.map((h) => (
              <button
                key={h.id}
                type="button"
                class="g-pin"
                data-active={spot.id === h.id ? "true" : undefined}
                style={{ left: `${h.xPct}%`, top: `${h.yPct}%` }}
                onClick={() => setSpotId(h.id)}
              >
                {h.label}
              </button>
            ))}
          </div>

          <aside class="g-inspect-sheet" key={spot.id} aria-live="polite">
            <span class="g-inspect-kicker">{spot.kind}</span>
            <h4>{spot.title}</h4>
            <p class="g-inspect-sub">{spot.subtitle}</p>
            <ul class="g-inspect-dl">
              {spot.rows.map((r) => (
                <li key={r.k}>
                  <span>{r.k}</span>
                  <strong>{r.v}</strong>
                </li>
              ))}
            </ul>
            <p class="g-inspect-note">{spot.note}</p>
          </aside>
        </div>
      </div>
    </Beat>
  );
}
