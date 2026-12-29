/** Charts and shared types of the documentary and the tutorial. The home page is in `src/site`. */
import { useEffect, useRef, useState } from "preact/hooks";
import { CORPUS_FACTS as corpus } from "../corpus-facts";
import type { EpisodeManifestEntry } from "./episode-registry";
import { SOLO_EQUIVALENT_N20 } from "./platform-manifest";
import { landingSeries, millions, endLead, type Scores } from "./score-series";
import type { Navigate } from "./screens";
import { resolvePublicUrl } from "../../public-url";

export interface OpenCityRunOptions {
  day?: number;
  era?: "act1" | "act2";
  lens?: string;
}
export interface Doors {
  navigate: Navigate;
  atlas: () => void;
  watch: (story: EpisodeManifestEntry) => void;
}
export function ParityPlate({ inspect }: { inspect: (id: string) => void }) {
  const [active, setActive] = useState<string>();
  const bar = SOLO_EQUIVALENT_N20.find((b) => b.id === active);
  return (
    <div class="lab-bars" data-reveal="">
      <p>
        <strong>Solo equivalents:</strong> how many AIs working alone it would take to match this team of 20.{" "}
        <strong>20 means nothing was lost by working together.</strong>
      </p>
      <div class="parity-key">
        <span>lost to coordination</span>Parity 20
      </div>
      <div class="parity-rows" onMouseLeave={() => setActive(undefined)}>
        {SOLO_EQUIVALENT_N20.map((b, i) => (
          <button
            key={b.id}
            data-muted={!!active && active !== b.id}
            style={{ "--i": i }}
            onMouseEnter={() => setActive(b.id)}
            onFocus={() => setActive(b.id)}
            onBlur={() => setActive(undefined)}
            onClick={() =>
              inspect(b.id === "sol" ? "parity" : b.id === "opus" ? "opus-gap" : "parity-" + b.id)
            }
          >
            <span>
              <img src={resolvePublicUrl(b.logo)} alt="" width="20" height="20" data-lab={b.labId} />
              {b.shortName}
            </span>
            <i>
              <b style={{ width: (100 * b.score) / b.maxScore + "%" }} />
              <em />
            </i>
            <output>{b.score.toFixed(1)}</output>
          </button>
        ))}
      </div>
      <div class="parity-note" aria-live="polite">
        {bar ? (
          <>
            <strong>
              Day 100 · Team average {bar.teamAverage} · One AI alone {bar.soloAverage}
            </strong>
            <br />2 teams, matched to solo cities on the same two seeds.
          </>
        ) : (
          <>
            {corpus.soloControlModelCount} of {corpus.modelCount} models have matched solo baselines.
            <br />
            Focus a model to compare scores. Select it to inspect the city.
          </>
        )}
      </div>
    </div>
  );
}
export function Overtake({ open, action = "Inspect in Research →" }: { open: () => void; action?: string }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof landingSeries>>>();
  const [day, setDay] = useState(167),
    [failed, setFailed] = useState(false),
    [active, setActive] = useState(false),
    [kbdFocus, setKbdFocus] = useState(false);
  const pointerDownRef = useRef(false);
  const host = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    void landingSeries()
      .then(setData)
      .catch(() => setFailed(true));
    const el = host.current!;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const a = data?.series.find((s) => s.runId === data.overtake.winnerRunId),
    b = data?.series.find((s) => s.runId === data.overtake.runnerUpRunId);
  const small = width < 520,
    h = small ? 252 : Math.min(390, width * 0.48),
    bottom = h - 28,
    left = small ? 39 : 54,
    right = width - (small ? 22 : 47);
  const x = (d: number) => left + ((d - 100) / 300) * (right - left),
    y = (score: number) => bottom - (score / 9e8) * (bottom - 30);
  const at = (s: Scores, d: number) => s.scores[d - 100]!;
  const path = (s: Scores) => "M" + s.days.map((d, i) => x(d) + " " + y(s.scores[i]!)).join("L");
  const cross = data?.overtake.day ?? 167,
    cy = a ? y(at(a, cross)) : 0;
  return (
    <figure class="lab-plot" ref={host} data-reveal="">
      {a && b && width > 0 ? (
        <>
          <figcaption>
            <span>This city</span>
            <span>Its twin (same model, different seed)</span>
          </figcaption>
          <div class="plot-canvas" style={{ height: h }} data-kbd-focus={kbdFocus ? "true" : undefined}>
            <svg
              width={width}
              height={h}
              role="img"
              aria-label={"Lead changes on Day " + cross + ". The final lead is " + endLead(a, b)}
            >
              {[0, 300, 600, 900].map((m) => (
                <g key={m}>
                  <path d={"M" + left + " " + y(m * 1e6) + "H" + right} stroke="currentColor" opacity=".17" />
                  <text x={left - 7} y={y(m * 1e6) + 4} text-anchor="end">
                    {m ? m + "M" : 0}
                  </text>
                </g>
              ))}
              {[100, 200, 300, 400].map((d) => (
                <text key={d} x={x(d)} y={bottom + 21} text-anchor="middle">
                  {d}
                </text>
              ))}
              <path
                class="plot-area"
                d={path(a) + "V" + bottom + "H" + left + "Z"}
                fill="var(--lab-accent)"
                fill-opacity=".1"
              />
              {[b, a].map((s) => (
                <path
                  key={s.runId}
                  d={path(s)}
                  fill="none"
                  stroke={s === a ? "var(--lab-accent)" : "currentColor"}
                  stroke-width="2.5"
                  pathLength="1"
                  class={"plot-line" + (s === a ? " winner" : "")}
                />
              ))}
              <path d={"M" + x(cross) + " " + cy + "v-56"} stroke="currentColor" />
              <circle cx={x(cross)} cy={cy} r="4" fill="var(--lab-accent)" />
              <text x={Math.max(left, x(cross) - 45)} y={cy - 64}>
                Day {cross} · Lead changes
              </text>
              <path
                d={"M" + (right + 4) + " " + y(a.d400Score) + "h8V" + y(b.d400Score) + "h-8"}
                fill="none"
                stroke="var(--lab-accent)"
              />
              <text class="plot-lead" x={right} y={y(a.d400Score) - 12} text-anchor="end">
                {endLead(a, b)}
              </text>
              {active && (
                <g>
                  <path d={"M" + x(day) + " 28V" + bottom} stroke="currentColor" opacity=".4" />
                  {[b, a].map((s) => (
                    <circle
                      key={s.runId}
                      cx={x(day)}
                      cy={y(at(s, day))}
                      r="5"
                      stroke="var(--lab-bg)"
                      stroke-width="2"
                      fill={s === a ? "var(--lab-accent)" : "currentColor"}
                    />
                  ))}
                </g>
              )}
            </svg>
            <input
              type="range"
              min="100"
              max="400"
              value={day}
              aria-label="Inspect scores by day"
              aria-valuetext={"Day " + day + ", " + millions(at(a, day)) + " versus " + millions(at(b, day))}
              style={{ left: left + "px", width: right - left + "px" }}
              onPointerDown={() => {
                pointerDownRef.current = true;
                setKbdFocus(false);
              }}
              onPointerUp={() => {
                pointerDownRef.current = false;
              }}
              onInput={(e) => setDay(+e.currentTarget.value)}
              onFocus={() => {
                setActive(true);
                if (!pointerDownRef.current) setKbdFocus(true);
              }}
              onBlur={() => {
                setActive(false);
                setKbdFocus(false);
                pointerDownRef.current = false;
              }}
              onPointerLeave={(e) => {
                if (document.activeElement !== e.currentTarget) setActive(false);
              }}
              onPointerMove={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setActive(true);
                setDay(Math.round(100 + 300 * Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))));
              }}
            />
          </div>
          <div class="plot-readout">
            <span>Day {active ? day : 400}</span>
            {[a, b].map((s) => (
              <span key={s.runId}>
                {active ? s.runId : s === a ? "This city" : "Its twin"} ·{" "}
                {millions(at(s, active ? day : 400))}
              </span>
            ))}
          </div>
          <button class="plot-open" onClick={open}>
            {action}
          </button>
        </>
      ) : (
        <p role="status">{failed ? "Score history unavailable." : "Reading the scores…"}</p>
      )}
    </figure>
  );
}
