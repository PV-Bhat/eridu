import { useState } from "preact/hooks";
import { loadBenchRegistry, registryCounts, type BenchRun } from "../../bench/registry";
import { useBenchRegistry } from "../../bench/use-bench-registry";
import { resolvePublicUrl } from "../../public-url";
import { GITHUB_URL } from "../../prototype/platform/headcount-bench-data";
import "./data.css";

const FILES: readonly { path: string; name: string; about: string; size: string }[] = [
  { path: "/corpus/bench-registry.json", name: "Run registry", about: "One row for each completed run", size: "148 KB" },
  { path: "/corpus/eridu-all-runs-corpus.json", name: "Frozen corpus", about: "199 cities with daily scores after Day 100", size: "797 KB" },
  { path: "/corpus/landing-series.json", name: "Twin cities", about: "Two cities, Days 100 to 400", size: "21 KB" },
  { path: "/llms-full.txt", name: "Full reference", about: "Definitions, methods and limits in one text file", size: "Text" },
];

const COMMANDS = ["pip install project-eridu", "eridu play --demo"] as const;

const CITATION = `@misc{openeridu2026headcount,
  title  = {Headcount Bench: Can twenty AIs build a better city than one?},
  author = {Bhat, Pruthvi},
  year   = {2026},
  url    = {https://openeridu.com/bench}
}`;

const CSV_COLUMNS: readonly (keyof BenchRun)[] = [
  "id", "kind", "model", "modelId", "lab", "framing", "charter", "seed", "seats", "days",
  "activeScore", "d100Score", "d400Score", "restDay", "restScore", "runDate", "rules", "frozen",
];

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
  const counts = data && registryCounts(data.runs);
  const [failed, setFailed] = useState(false);
  return (
    <div class="page data">
      <h1>Data</h1>
      <p class="lead">
        {counts ? `${counts.total} completed runs from ${counts.labs} labs. ` : ""}Free to use under the
        MIT license.
      </p>
      <section>
        <h2>Downloads</h2>
        <ul class="files">
          {FILES.map((f) => (
            <li key={f.path}>
              <a href={resolvePublicUrl(f.path)} download={f.path.endsWith(".json") ? "" : undefined}>
                <b>{f.name}</b>
                <span>{f.about}</span>
                <small>{f.size}</small>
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
        </div>
        {failed && <p role="alert">The run list did not load. Try again.</p>}
      </section>
      <section class="data-pair">
        <div>
          <h2>Run it</h2>
          {COMMANDS.map((line) => (
            <div class="code" key={line}>
              <code>{line}</code>
              <Copy text={line} />
            </div>
          ))}
        </div>
        <div>
          <h2>Cite it</h2>
          <div class="code">
            <pre>{CITATION}</pre>
            <Copy text={CITATION} />
          </div>
        </div>
      </section>
    </div>
  );
}
