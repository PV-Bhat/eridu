import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { CORPUS_FACTS as corpus } from "../corpus-facts";
import { OpenEriduWordmark, ProjectEriduWordmark } from "./brand-logos";
import { EPISODE_REGISTRY, type EpisodeManifestEntry } from "./episode-registry";
import { SOLO_EQUIVALENT_N20, VERSION } from "./platform-manifest";import { useReveal } from "./use-reveal";
import { landingSeries, millions, endLead, type Scores } from "./score-series";
import type { Navigate } from "./screens";
import { resolvePublicUrl } from "../run-adapter";
import { HeadcountExplorer, ModelLogo, Tally, type BenchView } from "./headcount-explorer";
import {
  BENCHMARK_NAME,
  BENCHMARK_QUESTION,
  GITHUB_URL,
  HEADCOUNT_KPIS,
  RESEARCH_FIELDS,
  TWIN_CITIES as twins,
} from "./headcount-bench-data";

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
export function Episodes({
  watch,
  onHoverEpisode,
}: Pick<Doors, "watch"> & { onHoverEpisode?: (ep: EpisodeManifestEntry | null) => void }) {
  return (
    <div class="lab-episodes" onMouseLeave={() => onHoverEpisode?.(null)}>
      {EPISODE_REGISTRY.map((ep) => (
        <div
          key={ep.id}
          class="lab-episode-row"
          data-episode-id={ep.id}
          onMouseEnter={() => onHoverEpisode?.(ep)}
          onFocusIn={() => onHoverEpisode?.(ep)}
        >
          <button disabled={ep.status !== "playable"} onClick={() => watch(ep)}>
            <span>{ep.number}</span>
            <div>
              <strong>{ep.title}</strong>
              <p>{ep.logline}</p>
            </div>
            <span>{ep.durationLabel}</span>
            <small>{ep.status === "playable" ? "Watch" : "In production"}</small>
          </button>
        </div>
      ))}
    </div>
  );
}

const commands = ["pip install project-eridu", "eridu play --demo", "Spin up ERiDU and let our agents play"];
export function Terminal() {
  const [copied, setCopied] = useState("");
  return (
    <div class="lab-terminal">
      {commands.map((line, i) => (
        <button
          key={line}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(line);
              setCopied(line);
              window.setTimeout(() => setCopied(""), 2000);
            } catch {
              setCopied("failed");
            }
          }}
        >
          <code>
            <span>{i === 2 ? "›" : "$"}</span> {line}
          </code>
          <small aria-live="polite">{copied === line ? "Copied" : "Copy"}</small>
        </button>
      ))}
      {copied === "failed" && <p>Select the command to copy it manually.</p>}
    </div>
  );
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

/** A real, crawlable link that routes inside the app on a plain click. */
function RouteLink({
  href,
  go,
  class: className,
  children,
}: {
  href: string;
  go: () => void;
  class?: string;
  children: ComponentChildren;
}) {
  return (
    <a
      href={href}
      class={className}
      onClick={(e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        go();
      }}
    >
      {children}
    </a>
  );
}

const LENSES = ["City", "Agents", "Trade", "Policies", "Signals", "Awake", "Score", "Curtain Split"] as const;

interface LandingProps extends Doors {
  research: (finding?: string, tab?: string) => void;
  theme?: "light" | "dark";
  onToggleTheme?: () => void;
}

export function OpenEriduLanding({ navigate, atlas, research, theme = "light", onToggleTheme }: LandingProps) {
  const root = useReveal();
  const [menu, setMenu] = useState(false);
  const [view, setView] = useState<BenchView>("retention");
  function jump(id: string, nextView?: BenchView) {
    setMenu(false);
    if (nextView) setView(nextView);
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    root.current?.querySelector("#" + id)?.scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "start" });
  }
  const play = () => navigate("play");
  const findings = () => research();
  const data = () => research(undefined, "data");
  return (
    <main ref={root} class="open-eridu-landing">
      <header class="hb-header" onKeyDown={(e) => e.key === "Escape" && setMenu(false)}>
        <div class="hb-width">
          <RouteLink href="./" class="hb-brand" go={() => jump("headcount-bench")}>
            <OpenEriduWordmark height={38} title="Open ERiDU" />
          </RouteLink>
          <button
            type="button"
            class="hb-menu"
            aria-expanded={menu}
            aria-controls="hb-nav"
            onClick={() => setMenu(!menu)}
          >
            {menu ? "Close" : "Menu"}
          </button>
          <nav id="hb-nav" aria-label="Primary navigation" data-open={menu}>
            <RouteLink href="#headcount-bench" go={() => jump("headcount-bench")}>{BENCHMARK_NAME}</RouteLink>
            <RouteLink href="#leaderboard" go={() => jump("leaderboard", "retention")}>Leaderboard</RouteLink>
            <RouteLink href="#leaderboard" go={() => jump("leaderboard", "failures")}>Findings</RouteLink>
            <RouteLink href="?screen=play" go={play}>Project ERiDU</RouteLink>
            <RouteLink href="?screen=research" go={findings}>Research</RouteLink>
            <RouteLink href="?screen=research&tab=data" go={data}>Data</RouteLink>
            <a href={GITHUB_URL} target="_blank" rel="noopener">GitHub</a>
            {onToggleTheme && (
              <button type="button" onClick={onToggleTheme}>
                {theme === "dark" ? "Light theme" : "Dark theme"}
              </button>
            )}
          </nav>
        </div>
      </header>

      <section class="hb-hero" id="headcount-bench">
        <div class="hb-width">
          <p class="hb-badge">HEADCOUNT BENCH · BY OPEN ERiDU · RELEASE {VERSION}</p>
          <h1>{BENCHMARK_QUESTION}</h1>
          <div class="hb-hero-grid">
            <div>
              <p class="hb-lead">
                Open ERiDU builds Project ERiDU, an open 3D environment for studying {RESEARCH_FIELDS} as swarms grow.{" "}
                {BENCHMARK_NAME}, the evaluation suite inside it, asks whether a team of AI agents outproduces the same
                number working alone, over 100 active days and 300 with every model switched off.
              </p>
              <div class="hb-actions">
                <RouteLink class="hb-btn is-primary" href="?screen=play" go={play}>Enter Project ERiDU →</RouteLink>
                <RouteLink class="hb-btn" href="?screen=research" go={findings}>Explore Interactive Findings</RouteLink>
                <RouteLink class="hb-btn" href="?screen=research&tab=data" go={data}>
                  Download Corpus &amp; Kaggle Brief
                </RouteLink>
              </div>
            </div>
            <figure class="hb-count">
              <figcaption>What a team of 20 is worth in soloists, Day 100</figcaption>
              <ul>
                {SOLO_EQUIVALENT_N20.map((b) => (
                  <li key={b.id}>
                    <span class="hb-model">
                      <ModelLogo logo={b.logo} labId={b.labId} size={18} />
                      {b.shortName}
                    </span>
                    <Tally
                      total={b.maxScore}
                      filled={b.score}
                      label={`${b.score.toFixed(1)} of ${b.maxScore} solo equivalents`}
                    />
                    <b>{b.score.toFixed(1)}</b>
                  </li>
                ))}
              </ul>
            </figure>
          </div>
          <dl class="hb-kpis">
            {HEADCOUNT_KPIS.map((k) => (
              <div key={k.id} tabIndex={0} aria-describedby={"hb-kpi-" + k.id}>
                <dt>{k.label}</dt>
                <dd>
                  <b>{k.value}</b>
                  <span>{k.summary}</span>
                </dd>
                <dd class="hb-tip" id={"hb-kpi-" + k.id}>{k.detail}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section class="hb-section" id="leaderboard">
        <div class="hb-width">
          <h2>Leaderboard</h2>
          <HeadcountExplorer view={view} setView={setView} research={research} atlas={atlas} />
        </div>
      </section>

      <section class="hb-section" id="project-eridu">
        <div class="hb-width">
          <article class="hb-portal">
            <img
              decoding="async"
              src={resolvePublicUrl("/boot/dawn.webp")}
              width="1920"
              height="1080"
              alt="A Roman harbor city at dawn in Project ERiDU: a red-domed citadel, market stalls and ships on the canal"
            />
            <div class="hb-portal-copy">
              <ProjectEriduWordmark height={104} idPrefix="portal" title="Project ERiDU" />
              <h2>Walk through the cities behind the numbers.</h2>
              <p>
                An open 3D environment for studying {RESEARCH_FIELDS} as swarms grow. {BENCHMARK_NAME} runs inside it.
              </p>
              <div class="hb-actions">
                <RouteLink class="hb-btn is-primary" href="?screen=play" go={play}>
                  Launch Project ERiDU Observatory →
                </RouteLink>
                <RouteLink class="hb-btn" href="?screen=research" go={() => navigate("research")}>
                  Watch Research Documentary
                </RouteLink>
                <button type="button" class="hb-btn" onClick={atlas}>
                  Open World ({corpus.totalCompleteRuns} Cities)
                </button>
              </div>
            </div>
            <ul class="hb-lenses" aria-label="Ways to see a city">
              {LENSES.map((lens) => (
                <li key={lens}>{lens}</li>
              ))}
            </ul>
          </article>
        </div>
      </section>

      <section class="hb-section" id="twin-cities">
        <div class="hb-width">
          <h2>The city that was behind won, with every AI switched off.</h2>
          <p class="hb-lead">
            Two cities, same model, different seed. The trailing one overtakes on Day {twins.crossoverDay} on the rules
            its agents left behind.
          </p>
          <dl class="hb-twins">
            <div>
              <dt>Day {twins.crossoverDay}, lead changes</dt>
              <dd>{twins.crossoverM[0].toFixed(1)}M vs {twins.crossoverM[1].toFixed(1)}M</dd>
            </div>
            <div>
              <dt>Day 400</dt>
              <dd>{twins.day400M[0]}M vs {twins.day400M[1]}M</dd>
            </div>
            <div>
              <dt>Final lead</dt>
              <dd>+{twins.leadM}M</dd>
            </div>
            <div>
              <dt>Growth after Day 100</dt>
              <dd>{twins.multiple}x</dd>
            </div>
          </dl>
          <Overtake open={() => research("overtake")} action="Inspect in 3D Documentary →" />
        </div>
      </section>

      <section class="hb-section" id="reproduce">
        <div class="hb-width hb-reproduce">
          <div>
            <h2>Reproduce it.</h2>
            <dl class="hb-sources">
              <div>
                <dt>Kaggle</dt>
                <dd>
                  <a href="./llms-full.txt">Benchmark brief</a>
                  <a href="./corpus/eridu-all-runs-corpus.json">{corpus.totalCompleteRuns}-city corpus (JSON)</a>
                </dd>
              </div>
              <div>
                <dt>Frontier labs</dt>
                <dd>
                  <a href={GITHUB_URL} target="_blank" rel="noopener">Source on GitHub</a>
                  <a href="./llms.txt">llms.txt</a>
                </dd>
              </div>
              <div>
                <dt>Academic</dt>
                <dd>
                  <RouteLink href="?screen=research&tab=data" go={data}>CSV and BibTeX</RouteLink>
                  <a href="./corpus/landing-series.json">Day 100 to 400 series (JSON)</a>
                </dd>
              </div>
            </dl>
          </div>
          <Terminal />
        </div>
      </section>

      <footer class="hb-footer">
        <div class="hb-width">
          <OpenEriduWordmark height={36} idPrefix="footer" title="Open ERiDU" />
          <RouteLink href="?screen=play" go={play}>Project ERiDU</RouteLink>
          <RouteLink href="?screen=research" go={findings}>Research</RouteLink>
          <a href="./llms.txt">llms.txt</a>
          <a href="./llms-full.txt">llms-full.txt</a>
          <span>{VERSION}</span>
        </div>
      </footer>
    </main>
  );
}

export default OpenEriduLanding;
