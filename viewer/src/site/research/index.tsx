/**
 * Editorial Research Benchmarks & Findings (`/research`): fast, scannable, 100% zero-3D publication page.
 *
 * The interactive 3D Research Explorer now lives at `/explore?mode=research` via lazy import of
 * `./research-explorer` (`ResearchExplorerView`). Nothing here reaches Three.js or `research-stage-boot`.
 */
import type { VNode } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { useBenchRegistry } from "../../bench/use-bench-registry";
import {
  BENCHMARK_DATA_DATE,
  HEADCOUNT_COLUMNS,
  HEADCOUNT_MODELS,
  HEADCOUNT_TOTALS,
  formatMetric,
  sortHeadcountModels,
  type HeadcountMetric,
} from "../../prototype/platform/headcount-bench-data";
import { DATA_FOOTNOTES, FLAGSHIP_FINDINGS, type FlagshipFinding } from "../../prototype/research/findings-catalog";
import { resolvePublicUrl } from "../../public-url";
import { FindingChart } from "./finding-charts";
import { LAB_LOGOS } from "./runs";
import "./research-editorial.css";

export interface DiveTarget {
  runId: string;
  day?: number;
  lens?: string;
  returnTo?: string;
}

export interface ResearchViewProps {
  onDiveToExplore?: (target: DiveTarget) => void;
  initialFindingId?: string;
  initialRunId?: string;
}

type FindingFilter = "all" | "corpus" | "pilot";

function exploreWorldHref(runId: string, day: number, lens: string): string {
  const qs = new URLSearchParams({ run: runId, day: String(day), lens });
  return `./explore?${qs.toString()}`;
}

function researchExplorerHref(findingId?: string): string {
  const qs = new URLSearchParams({ mode: "research" });
  if (findingId) qs.set("finding", findingId);
  return `./explore?${qs.toString()}`;
}

function modelInspectHref(inspect: string | null): string {
  if (!inspect || inspect === "archive") return "./explore";
  if (["parity", "capability", "promise-gap", "boundaries", "secret-order", "imports", "institutionalization"].includes(inspect)) {
    return researchExplorerHref(inspect);
  }
  if (inspect === "beat-parity") return exploreWorldHref("hydrogen-castle-n20-06", 100, "score");
  if (inspect === "opus-gap") return exploreWorldHref("opus-castle-n20-01", 100, "agents");
  return "./explore";
}

function FindingCard({ finding }: { finding: FlagshipFinding }): VNode {
  const isPilot = finding.pilot !== null;
  const explorerUrl = researchExplorerHref(finding.id);
  const worldUrl = exploreWorldHref(finding.runId, finding.day, finding.lens);
  const compareUrl = finding.compareRunId
    ? exploreWorldHref(finding.compareRunId, finding.day, finding.lens)
    : null;

  return (
    <article class="re-card" id={`finding-${finding.id}`} tabIndex={-1}>
      <header class="re-card-top">
        <span class="re-card-num">Finding {String(finding.number).padStart(2, "0")} / 07</span>
        <span class={isPilot ? "re-badge is-pilot" : "re-badge"}>
          {isPilot ? finding.pilot : "Corpus"}
        </span>
        <span class="re-card-lens">
          Day {finding.day} · {finding.lens} lens
        </span>
      </header>

      <div class="re-card-body">
        <div>
          <h2>{finding.claim}</h2>
          <dl class="re-callout">
            <dd>{finding.metric.value}</dd>
            <dt>{finding.metric.label}</dt>
          </dl>
          <p class="re-detail">{finding.detail}</p>
          <p class="re-caveat">
            <strong>Limits</strong>
            {finding.caveat}
          </p>
        </div>

        <FindingChart id={finding.id} />
      </div>

      <footer class="re-card-foot">
        <a class="re-btn is-primary is-sm" href={explorerUrl}>
          Open in Research Explorer →
        </a>
        <a class="re-btn is-sm" href={worldUrl}>
          Inspect 3D World →
        </a>
        {compareUrl && finding.compareRunId && (
          <a class="re-twin-link" href={compareUrl}>
            Compare twin ({finding.compareRunId})
          </a>
        )}
      </footer>
    </article>
  );
}

export function ResearchView(props: ResearchViewProps): VNode {
  const registry = useBenchRegistry();
  const [filter, setFilter] = useState<FindingFilter>("all");
  const [sortKey, setSortKey] = useState<HeadcountMetric>("retention");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");

  useEffect(() => {
    const requested = props.initialFindingId ?? new URLSearchParams(location.search).get("finding");
    if (!requested) return;
    setFilter("all");
    const timer = window.setTimeout(() => {
      const el = document.getElementById(`finding-${requested}`);
      if (el) {
        el.scrollIntoView({ behavior: "auto", block: "start" });
        el.focus({ preventScroll: true });
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [props.initialFindingId]);

  const runs = registry.data?.runs ?? null;
  const corpusCount = useMemo(() => runs?.filter((r) => r.kind === "corpus").length ?? null, [runs]);
  const pilotCount = useMemo(() => runs?.filter((r) => r.kind === "pilot").length ?? null, [runs]);

  const visibleFindings = useMemo(() => {
    if (filter === "pilot") return FLAGSHIP_FINDINGS.filter((f) => f.pilot !== null);
    if (filter === "corpus") return FLAGSHIP_FINDINGS.filter((f) => f.pilot === null);
    return FLAGSHIP_FINDINGS;
  }, [filter]);

  const sortedModels = useMemo(
    () => sortHeadcountModels(HEADCOUNT_MODELS, sortKey, sortDir),
    [sortKey, sortDir],
  );

  const onSort = (key: HeadcountMetric) => {
    if (sortKey === key) setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const brandVars = {
    "--re-sun-url": `url("${resolvePublicUrl("/brand/open-eridu-sun-mark.svg")}")`,
  } as Record<string, string>;

  return (
    <div class="re-root" style={brandVars}>
      <div class="re-inner">
        <header class="re-masthead">
          <div>
            <div class="re-brand-row">
              <span class="re-sun-mark" aria-hidden="true" />
              <p class="re-eyebrow">Open ERiDU · Research Benchmarks &amp; Findings</p>
            </div>
            <h1>What happens when AI agents build together.</h1>
            <p class="re-deck">
              Empirical findings from Project ERiDU and Headcount Bench: scaling parity, commitment gaps,
              strict job boundaries, covert capture, policy reuse, and zero-AI continuation across
              100 active days and 300 autonomous days.
            </p>
          </div>
          <div class="re-mast-side">
            <span class="re-mast-date">Updated {registry.data?.updatedAt ?? BENCHMARK_DATA_DATE}</span>
            <a class="re-btn is-primary" href={researchExplorerHref()}>
              Open Research Explorer →
            </a>
          </div>
        </header>

        <dl class="re-kpis" aria-label="Headcount Bench headline counts">
          <div class="re-kpi">
            <dd>{HEADCOUNT_TOTALS.trajectories}</dd>
            <dt>Audited trajectories</dt>
            <p>{HEADCOUNT_TOTALS.frontierRuns} frontier · {HEADCOUNT_TOTALS.compactRuns} compact 9B</p>
          </div>
          <div class="re-kpi">
            <dd>{runs ? runs.length : HEADCOUNT_TOTALS.registryRuns}</dd>
            <dt>Registry runs</dt>
            <p>
              {corpusCount !== null && pilotCount !== null
                ? `${corpusCount} corpus · ${pilotCount} pilots`
                : `${HEADCOUNT_TOTALS.registryRuns - HEADCOUNT_TOTALS.registryPilots} corpus · ${HEADCOUNT_TOTALS.registryPilots} pilots`}
            </p>
          </div>
          <div class="re-kpi">
            <dd>{HEADCOUNT_TOTALS.matchedModelsAtParity} / {HEADCOUNT_TOTALS.matchedModels}</dd>
            <dt>Standard N=20 at parity</dt>
            <p>Best standard: Sol 16.8 / 20</p>
          </div>
          <div class="re-kpi">
            <dd>{FLAGSHIP_FINDINGS.length}</dd>
            <dt>Flagship findings</dt>
            <p>5 corpus · 2 governance pilots</p>
          </div>
        </dl>

        <nav class="re-filter-bar" aria-label="Filter findings and jump links">
          <div class="re-tabs" role="group" aria-label="Finding scope">
            <button type="button" class="re-tab" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>
              All ({FLAGSHIP_FINDINGS.length})
            </button>
            <button type="button" class="re-tab" aria-pressed={filter === "corpus"} onClick={() => setFilter("corpus")}>
              Corpus (5)
            </button>
            <button type="button" class="re-tab" aria-pressed={filter === "pilot"} onClick={() => setFilter("pilot")}>
              Pilots (2)
            </button>
          </div>

          <div class="re-jumps">
            {visibleFindings.map((f) => (
              <a key={f.id} class="re-jump" href={`#finding-${f.id}`}>
                0{f.number}
              </a>
            ))}
            <a class="re-jump" href="#model-ledger">Model ledger</a>
            <a class="re-jump" href="#methodology">Notes</a>
          </div>
        </nav>

        <section class="re-findings" aria-label="Flagship findings">
          {visibleFindings.map((f) => (
            <FindingCard key={f.id} finding={f} />
          ))}
        </section>

        <div class="re-divider" aria-hidden="true">
          <span class="re-divider-mark">
            <span class="re-sun-mark is-sm" />
          </span>
        </div>

        <section id="model-ledger" aria-label="Model comparison ledger">
          <div class="re-ledger-head">
            <div>
              <p class="re-eyebrow">Model Ledger</p>
              <h2>Cross-model benchmark summary</h2>
            </div>
            <p>
              Select any column header to sort. Unreported cells stay blank where the audited release
              does not have matched runs.
            </p>
          </div>

          <div class="re-table-wrap">
            <table class="re-table">
              <thead>
                <tr>
                  <th scope="col">Model &amp; Lab</th>
                  {HEADCOUNT_COLUMNS.map((col) => {
                    const active = sortKey === col.key;
                    const ariaSort = active ? (sortDir === "desc" ? "descending" : "ascending") : "none";
                    return (
                      <th scope="col" class="is-num" key={col.key} aria-sort={ariaSort}>
                        <button
                          type="button"
                          class="re-sort-btn"
                          data-active={active ? "true" : undefined}
                          title={col.definition}
                          onClick={() => onSort(col.key)}
                        >
                          <span>{col.label}</span>
                          <span aria-hidden="true">{active ? (sortDir === "desc" ? "v" : "^") : ""}</span>
                        </button>
                      </th>
                    );
                  })}
                  <th scope="col" class="is-num">3D View</th>
                </tr>
              </thead>
              <tbody>
                {sortedModels.map((m) => {
                  const logo = LAB_LOGOS[m.labId] ?? m.logo;
                  return (
                    <tr key={m.id}>
                      <td>
                        <div class="re-model-cell">
                          {logo && (
                            <img
                              data-lab={m.labId}
                              src={resolvePublicUrl(logo)}
                              alt=""
                              width="17"
                              height="17"
                              loading="lazy"
                            />
                          )}
                          <div>
                            <span class="re-model-name">{m.name}</span>
                            <span class="re-model-lab">{m.lab}</span>
                            {m.note && <p class="re-model-note">{m.note}</p>}
                          </div>
                        </div>
                      </td>
                      {HEADCOUNT_COLUMNS.map((col) => {
                        const val = m[col.key];
                        const pct = val !== null && col.max !== null ? Math.min(100, (val / col.max) * 100) : null;
                        return (
                          <td class="is-num re-mono" key={col.key}>
                            {val === null ? (
                              <span style={{ opacity: 0.45 }}>n/a</span>
                            ) : (
                              <div class="re-val-cell">
                                <span>{formatMetric(col.key, val)}</span>
                                {pct !== null && (
                                  <span class={col.key === "day40Synergy" && val > 1 ? "re-mini-bar is-accent" : "re-mini-bar"}>
                                    <i style={{ width: `${pct.toFixed(1)}%` }} />
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                        );
                      })}
                      <td class="is-num">
                        {m.inspect ? (
                          <a class="re-table-link" href={modelInspectHref(m.inspect)}>
                            Inspect →
                          </a>
                        ) : (
                          <span class="re-mono" style={{ opacity: 0.45, fontSize: "11px" }}>Track B</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section id="methodology" style={{ marginTop: "48px" }} aria-label="Methodology notes">
          <p class="re-eyebrow" style={{ marginBottom: "10px" }}>Methodology &amp; Archive Notes</p>
          <div class="re-notes-grid">
            <div class="re-note-item">
              <span class="re-badge">Act II Footnote</span>
              <h3>{DATA_FOOTNOTES.deadline.title}</h3>
              <p>{DATA_FOOTNOTES.deadline.detail}</p>
            </div>
            <div class="re-note-item">
              <span class="re-badge">Episode 1</span>
              <h3>{DATA_FOOTNOTES.episode1.title}</h3>
              <p>{DATA_FOOTNOTES.episode1.detail}</p>
            </div>
          </div>

          <div class="re-crosslinks">
            <div class="re-crosslinks-group">
              <a class="re-btn is-primary" href="./explore">Open ERiDU Explorer Hub →</a>
              <a class="re-btn" href="./bench">Benchmarks</a>
              <a class="re-btn" href="./data">Open Data Archive</a>
              <a class="re-btn" href="./guide">Interactive Guide</a>
            </div>
            <span class="re-eyebrow">294 public replays · 0 KB Three.js on this page</span>
          </div>
        </section>
      </div>
    </div>
  );
}
