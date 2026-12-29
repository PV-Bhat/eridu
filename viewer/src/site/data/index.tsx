import { useMemo, useState } from "preact/hooks";
import { loadBenchRegistry, registryCounts, type BenchRun } from "../../bench/registry";
import { useBenchRegistry } from "../../bench/use-bench-registry";
import { resolvePublicUrl } from "../../public-url";
import { GITHUB_URL } from "../../prototype/platform/headcount-bench-data";
import { screenHref } from "../routes";
import "./data.css";

const FILES: readonly { path: string; format: string; name: string; about: string; size: string }[] = [
  { path: "/corpus/bench-registry.json", format: "JSON", name: "Run registry", about: "One row for each completed run", size: "148 KB" },
  { path: "/corpus/eridu-all-runs-corpus.json", format: "JSON", name: "Frozen corpus", about: "199 frozen cities (179 continuations, 174 to Day 400)", size: "797 KB" },
  { path: "/corpus/landing-series.json", format: "JSON", name: "Twin cities", about: "Two cities, Days 100 to 400", size: "21 KB" },
  { path: "/llms-full.txt", format: "TXT", name: "Full reference", about: "Definitions, methods and limits in one text file", size: "Text" },
];

const COMMANDS = ["pip install project-eridu", "eridu play --demo"] as const;

const CITATION = `@misc{openeridu2026headcount,
  title  = {Headcount Bench v13.0.0: Can twenty AIs build a better city than one?},
  author = {Bhat, Pruthvi},
  year   = {2026},
  url    = {https://openeridu.com/}
}`;

const CSV_COLUMNS: readonly (keyof BenchRun)[] = [
  "id", "kind", "model", "modelId", "lab", "framing", "charter", "seed", "seats", "days",
  "activeScore", "d100Score", "d400Score", "restDay", "restScore", "runDate", "rules", "frozen",
];

function SunMark() {
  const url = `url("${resolvePublicUrl("/brand/open-eridu-sun-mark.svg")}")`;
  return <span class="d-sun-mark" aria-hidden="true" style={{ "--sun-mark": url }} />;
}

export function toCsv(runs: readonly BenchRun[]): string {
  const cell = (value: unknown) => {
    const text = value === null ? "" : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [CSV_COLUMNS.join(","), ...runs.map((run) => CSV_COLUMNS.map((key) => cell(run[key])).join(","))].join("\n") + "\n";
}

async function downloadCsv() {
  const { runs } = await loadBenchRegistry(resolvePublicUrl);
  const href = URL.createObjectURL(new Blob([toCsv(runs)], { type: "text/csv;charset=utf-8" }));
  Object.assign(document.createElement("a"), { href, download: "headcount-bench-runs.csv" }).click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

function Copy({ text }: { text: string }) {
  const [state, setState] = useState<"Copy" | "Copied" | "Select the text to copy it">("Copy");
  return (
    <button
      type="button"
      class="copy"
      aria-live="polite"
      onClick={() =>
        navigator.clipboard.writeText(text).then(
          () => {
            setState("Copied");
            setTimeout(() => setState("Copy"), 2000);
          },
          () => setState("Select the text to copy it"),
        )
      }
    >
      {state}
    </button>
  );
}

export function DataPage() {
  const { data } = useBenchRegistry();
  const stats = useMemo(() => {
    if (!data) return null;
    const counts = registryCounts(data.runs);
    const corpusModels = new Set(data.runs.filter((r) => r.kind === "corpus").map((r) => r.model)).size;
    const pilotOnlyModels = counts.models - corpusModels;
    const d400 = data.runs.filter((r) => r.d400Score !== null).length;
    return { counts, corpusModels, pilotOnlyModels, d400, updatedAt: data.updatedAt };
  }, [data]);
  const [failed, setFailed] = useState(false);

  return (
    <div class="page data">
      <header class="data-masthead">
        <div>
          <p class="data-eyebrow">
            <SunMark />
            <span class="data-eyebrow-rule" aria-hidden="true" />
            <span>Open ERiDU &middot; Data Archive</span>
          </p>
          <h1>Open ERiDU Data</h1>
          <p class="lead">
            {stats ? `${stats.counts.total} completed runs from ${stats.counts.labs} labs (${stats.counts.corpus} benchmark, ${stats.counts.pilot} pilot; ${stats.counts.frozen} frozen cities). ` : ""}Free to use under the
            MIT license.
          </p>
        </div>
        <div class="data-stamp">
          <div class="data-stamp-meta">
            <strong>{stats ? `Updated ${stats.updatedAt}` : "Registry loading"}</strong>
          </div>
        </div>
      </header>

      {stats && (
        <dl class="data-kpis" aria-label="Archive summary">
          <div class="data-kpi">
            <dt>Completed runs</dt>
            <dd>{stats.counts.total}</dd>
            <small>{stats.counts.corpus} corpus, {stats.counts.pilot} pilot</small>
          </div>
          <div class="data-kpi">
            <dt>Frozen cities</dt>
            <dd>{stats.counts.frozen}</dd>
            <small>Citable Day 100 snapshot</small>
          </div>
          <div class="data-kpi">
            <dt>Day 400 runs</dt>
            <dd>{stats.d400}</dd>
            <small>300 days with AI off</small>
          </div>
          <div class="data-kpi">
            <dt>Models and labs</dt>
            <dd>{stats.corpusModels}</dd>
            <small>
              {stats.pilotOnlyModels > 0
                ? `${stats.pilotOnlyModels} pilot-only, ${stats.counts.labs} labs`
                : `Across ${stats.counts.labs} labs in registry`}
            </small>
          </div>
        </dl>
      )}

      <section>
        <p class="data-section-eyebrow">Archive 01 &middot; Canonical files</p>
        <h2>Downloads</h2>
        <ul class="files">
          {FILES.map((f) => (
            <li key={f.path}>
              <a href={resolvePublicUrl(f.path)} download={f.path.endsWith(".json") ? "" : undefined}>
                <span class="files-fmt">{f.format}</span>
                <span class="files-name">
                  <b>{f.name}</b>
                  <code>{f.path}</code>
                </span>
                <span class="files-about">{f.about}</span>
                <span class="files-size">
                  {f.size}
                  <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M8 2.5v7.5M4.8 7 8 10.2 11.2 7M3 13h10" />
                  </svg>
                </span>
              </a>
            </li>
          ))}
        </ul>
        <div class="data-actions">
          <button type="button" class="btn is-solid" onClick={() => downloadCsv().then(() => setFailed(false), () => setFailed(true))}>
            Download all runs as CSV
          </button>
          <a class="btn" href={GITHUB_URL}>
            Source on GitHub
          </a>
          <a class="data-inline-link" href={screenHref("bench")}>
            Inspect Headcount Bench &rarr;
          </a>
        </div>
        {failed && <p role="alert">The run list did not load. Try again.</p>}
      </section>

      <div class="data-divider" aria-hidden="true">
        <SunMark />
      </div>

      <section class="data-pair">
        <div>
          <p class="data-section-eyebrow">Reproduce 02 &middot; CLI</p>
          <h2>Run it</h2>
          {COMMANDS.map((line) => (
            <div class="code" key={line}>
              <code>{line}</code>
              <Copy text={line} />
            </div>
          ))}
        </div>
        <div>
          <p class="data-section-eyebrow">Citation 03 &middot; BibTeX</p>
          <h2>Cite it</h2>
          <div class="code">
            <pre>{CITATION}</pre>
            <Copy text={CITATION} />
          </div>
        </div>
      </section>

      <footer class="data-colophon">
        <div class="data-colophon-brand">
          <SunMark />
          <span>Open ERiDU Data &middot; MIT License</span>
        </div>
        <div class="data-colophon-links">
          <a href={screenHref("bench")}>Headcount Bench</a>
          <a href={screenHref("research")}>Research findings</a>
        </div>
      </footer>
    </div>
  );
}
