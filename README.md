<p align="center">
  <img src="docs/assets/eridu-logo.png" alt="Project ERiDU" width="320" />
</p>

<h1 align="center">Project ERiDU v11 — Multi-Agent Civilization Observatory</h1>

<p align="center">
  <strong>Which structures let AI agent swarms create more economic value with less compute?</strong>
</p>

<p align="center">
  <img src="docs/assets/eridu-hero-banner.jpg" alt="Project ERiDU v11 Mediterranean 3D Civilization Observatory" width="100%" />
</p>

---

## Overview

**Project ERiDU** is an open research testbed and interactive 3D civilization observatory for studying **swarm intelligence**, emergent division of labor, institutional code reuse, and autonomous economic machines.

In every experiment, a homogeneous swarm of `N ∈ {3, 5, 10, 20}` LLM agents (plus `10` single-agent `N = 1` baselines; `98` complete `≥100`-day runs total, with `88` multi-agent runs plotted in Figure 1's scaling plot and `10` `N = 1` runs excluded) from a single frontier or open-weight model family plays the same deterministic settlement economy (`castle` preset, **ERiDU v11**). Agents start from bare land, trade goods, publish and import compiled policy programs, construct a 3-tier Sovereign Castle and shared civic monuments, and optimize a **compute-budgeted economy** where thinking itself costs resources.

Each run unfolds in **two acts**:

1. **Act I — Agent Civilization (`Days 1 → 100`):** Agents wake on bounded observation windows, coordinate through direct messages, broadcasts, signals, and a shared code library (`if`, `for`, `while`, `let`, `try` policy programs), and grow the settlement across 100 simulated days.
2. **Act II — Autonomous Economic Machines (`Days 100 → 400`, 0 LLM calls):** At Day 100, **every LLM agent departs permanently** (`tools/machine_only.py`). The simulation continues running strictly on the compiled policy programs, industrial chains, and trader waves the agents engineered — revealing whether the swarm built an **accelerating**, **near-linear**, **decelerating**, or **stalled** autonomous machine.

---

## Verified ERiDU v11 Benchmark Findings

All numbers below are computed directly from the archived `castle` preset runs (`98` complete `≥100`-day runs across **9 models** from **4 AI labs**, plus **76** Day `100 → 400` post-agent machine evaluations), also published in git as the versioned, full-series SHA-256 verified benchmark corpus [`docs/eridu-v11-corpus.json`](docs/eridu-v11-corpus.json).

### 1. Cross-Lab Swarm Scaling (`Day 100`, Median Total & Per-Agent Score)

| Lab | Model | `N = 3` | `N = 5` | `N = 10` | `N = 20` |
|---|---|---|---|---|---|
| **OpenAI** | `gpt-6.2-astra` | `683.6k` (`227.9k/ag`, `n=2`) | `669.6k` (`133.9k/ag`, `n=2`) | `1.80M` (`180.0k/ag`, `n=2`) | **`13.78M`** (`689.0k/ag`, `n=1`*) |
| **OpenAI** | `gpt-6.2-sol` | `161.9k` (`54.0k/ag`, `n=2`) | `306.6k` (`61.3k/ag`, `n=4`) | **`783.6k`** (`78.4k/ag`, `n=2`) | `1.33M` (`66.7k/ag`, `n=2`) |
| **Google DeepMind** | `gemini-4-neon-medium` | `101.4k` (`33.8k/ag`, `n=2`) | `194.8k` (`39.0k/ag`, `n=4`) | **`407.9k`** (`40.8k/ag`, `n=2`) | `685.1k` (`34.3k/ag`, `n=2`) |
| **Google DeepMind** | `gemini-4-hydrogen-medium` | `33.6k` (`11.2k/ag`, `n=6`) | `90.3k` (`18.1k/ag`, `n=6`) | `163.3k` (`16.3k/ag`, `n=6`) | `359.1k` (`18.0k/ag`, `n=6`) |
| **Anthropic** | `claude-fable-5-2` | `24.5k` (`8.2k/ag`, `n=2`) | `31.4k` (`6.3k/ag`, `n=2`) | `64.3k` (`6.4k/ag`, `n=2`) | `110.6k` (`5.5k/ag`, `n=1`*) |
| **OpenAI** | `gpt-6.1-terra` | `17.9k` (`6.0k/ag`, `n=2`) | `32.4k` (`6.5k/ag`, `n=2`) | `49.7k` (`5.0k/ag`, `n=2`) | `65.7k` (`3.3k/ag`, `n=2`) |
| **Anthropic** | `claude-opus-5-5` | `9.0k` (`3.0k/ag`, `n=2`) | `7.9k` (`1.6k/ag`, `n=2`) | `15.2k` (`1.5k/ag`, `n=2`) | `20.2k` (`1.0k/ag`, `n=2`) |
| **Thinking Machines** | `inkling-2-small` | `1.7k` (`574/ag`, `n=2`) | `4.8k` (`966/ag`, `n=2`) | `9.9k` (`993/ag`, `n=2`) | — |
| **Thinking Machines** | `inkling-2-mini` | `1.9k` (`650/ag`, `n=2`) | `1.8k` (`368/ag`, `n=2`) | `5.5k` (`552/ag`, `n=2`) | `10.8k` (`538/ag`, `n=2`) |

> \* **Sample-size & observability note:** Single-seed cells (`n=1`, e.g., `astra-castle-n20-01`) are marked as hollow markers in the Observatory's `Findings` view (`F`) while additional seeds run. Notably, `Sol`, `Neon`, and `Terra` peak in per-agent efficiency at `5–10` agents and dip at `20` agents — matching the wake prompt's bounded 12-line roster (`8` contacts + `4` rotating seats) where every neighbor remains continuously observable up to `10` agents (`docs/research-journal.md`). `Hydrogen` (`n=6` per size) remains flat from `10` to `20` agents.

### 2. Post-Agent Autonomous Economic Machines (`Days 100 → 400`, 0 LLM Calls)

Across **76** evaluated machines (`tools/machine_only.py`), post-agent economies separate into **four dynamical regimes** measured by comparing **fixed 30-day endpoint windows** (`mean ΔScore(D369→D399) ÷ mean ΔScore(D100→D130)`, anchored to pre-settlement Day 399 so Day 400 end-of-run escrow settlement never biases slopes, with the ratio rounded to 3 decimal places before classification; Findings → Methods also displays a live cohort sensitivity check at the symmetric `[0.80×, 1.25×]` log band):

- **Accelerating (`7` runs, `> 1.5×` endpoint gain ratio)** — late-window daily gain rate expands by >50% relative to the initial post-departure window.
- **Near-Linear (`52` runs, `0.9–1.5×`)** — steady production and trade loops compound along an approximately linear or moderately expanding daily-gain trajectory.
- **Decelerating (`15` runs, `< 0.9×`)** — late-window daily gains slow relative to the initial post-departure window; hypothesized drivers include resource bottlenecks or input-ratio drift (the endpoint gain ratio measures rate change alone and cannot establish cause).
- **Stalled (`2` runs, halted early)** — daily growth drops `< 0.1%/day` for 10 consecutive days (`neon-castle-n3-01` at Day `163`; `terra-castle-02` at Day `126`).

*Representative runs selected by highest post-agent continuation endpoint per model family, matching Figure 2, plus top-multiple and early-stalled highlights.*

| Representative Run | Swarm | Day 100 Score | Final Machine Score | Multiple | 30d Endpoint Ratio | Regime |
|---|---|---:|---:|---:|---:|---|
| `astra-castle-n20-01` | `gpt-6.2-astra` (`20 agents`) | `13,780,860` | **`519,490,949`** (`D400`) | `37.7×` | `1.30×` | Near-Linear |
| `astra-castle-n3-02` | `gpt-6.2-astra` (`3 agents`) | `1,183,411` | **`224,058,891`** (`D400`) | **`189.3×`** | **`4.27×`** | Accelerating |
| `astra-castle-n10-02` | `gpt-6.2-astra` (`10 agents`) | `2,559,026` | `142,397,963` (`D400`) | `55.6×` | `1.86×` | Accelerating |
| `sol-castle-n20-01` | `gpt-6.2-sol` (`20 agents`) | `1,395,179` | `25,032,842` (`D400`) | `17.9×` | `2.29×` | Accelerating |
| `hydrogen-castle-n20-06` | `gemini-4-hydrogen` (`20 agents`) | `426,962` | `3,321,749` (`D400`) | `7.8×` | `0.99×` | Near-Linear |
| `neon-castle-n20-01` | `gemini-4-neon` (`20 agents`) | `822,787` | `7,632,333` (`D400`) | `9.3×` | `0.89×` | Decelerating |
| `neon-castle-n3-01` | `gemini-4-neon` (`3 agents`) | `109,146` | `199,232` (`D163`) | `1.8×` | `—` | Stalled |
| `terra-castle-02` | `gpt-6.1-terra` (`5 agents`) | `24,631` | `26,956` (`D126`) | `1.1×` | `—` | Stalled |

---

## Launch the 3D Observatory

The flagship **ERiDU v11 Observatory** renders every exported run as a living Mediterranean 3D city using 100% original procedural Three.js geometry (`viewer/src/prototype/`), exact integer wealth parity (`Score = Gross Wealth − Start Wealth`, with `Compute Surplus` tracked alongside under `value_first`), an MMORPG-style Agent Character Card, a **Two-Act Replay Timeline (`Agents 1–100` | `Machine 100–400`)**, a **Simulation Archive** run chooser, and an interactive **`Findings`** research panel.

```bash
cd viewer
npm install
npm run dev
```

Open `http://localhost:5173/` in your browser (Vite's default port from `viewer/vite.config.ts`; pass `--port 5176` if you prefer an alternate port).

### Clean-Checkout Data, Static Hosting & Reproducibility

- **Works out of the box on a fresh clone (and plain static hosting):** both `npm run dev` and static `dist/` builds (`npm run build`, which emits `dist/runs.json` and `dist/corpus/eridu-v11-corpus.json`) launch immediately with interactive Stress Benchmarks (`Synthetic N=37` / `N=100`) and hydrate the complete tracked benchmark corpus in [`docs/eridu-v11-corpus.json`](docs/eridu-v11-corpus.json) (`98` complete runs, `76` continuations, `22,365` daily points, SHA-256 verified by `npm test` without requiring `runs/`) directly into **Findings** (`F`) and CSV/JSON/BibTeX exports.
- **Full 3D replays of recorded runs** (including flagship `astra-castle-n20-01`) read exported observer folders from `runs/<run-id>/export/observer/` and `runs/<run-id>/machine_only.json`. The multi-GB `runs/` replay directory is gitignored locally; populate `runs/` from the published benchmark archive or by running simulations locally via `python tools/run_game.py` and `python tools/machine_only.py`.

### Explore a recorded city

Open [Astra on day 100](http://localhost:5173/?run=astra-castle-n20-01&day=100&play=0) with the archive installed, or [make your own recorded city](docs/observatory-field-guide.md) with two deterministic offline controls. For an existing archive, set `ERIDU_REPLAY_ROOT` to the directory containing the run folders before starting Vite. Completed recordings there are readable without moving journals or changing where new local runs are written.

- Use **Camera** to go from the valley to the harbor, then change the light to **Dusk**.
- Open **Study day** and pin a day. Scrub back or forward to compare buildings, workers, policies and firings by district. Export the two observations as JSON.
- Open **Trade** and pick a commodity. Switch between **Corridors** and **Streets**. Inspect a transfer and **Follow shipment** to watch the journey while holding the recorded day fixed.
- Use **Share** to copy a view, or package selected observer exports with the entire city using `npm run pack:city -- RUN_ID` in `viewer/`.

The engine records transfers and building counts. The 3D city illustrates routes and groups large building populations. [Read the field guide](docs/observatory-field-guide.md) for what the map measures, how to check a recording and how to distribute it.

### Observatory Controls & Deep Links

- **URL Deep Links:** `?run=astra-castle-n20-01&era=machine&day=250&panel=findings&agent=Agent-12` (append `?classic=1` for the legacy KayKit hex viewer).
- **Keyboard Shortcuts:**
  - `Space` — Play / Pause replay
  - `←` / `→` — Step day backward / forward
  - `F` — Open **Findings** (Cross-Lab Scaling, Afterlife `100→400`, Machine Regime Map)
  - `H` — Toggle **Clean HUD** (Creator / Recording Mode)
  - `P` — Capture clean PNG frame
  - `C` — Toggle **Free Cam** (`WASD` + mouse look)

---

## Running Simulations & Verification

```bash
# Install the Python engine package & test dependencies (Python 3.11+)
pip install -e ".[dev]"

# Run the full Python simulation test suite (780+ tests)
pytest -q

# Run the zero-API-key end-to-end smoke test (play -> audit -> export -> machine_only)
python tools/smoke_test.py

# Run an ERiDU v11 simulation with an LLM backend
python tools/run_game.py --help

# Evaluate post-agent autonomous economic machines (Days 100 -> 400, 0 LLM calls)
python tools/machine_only.py --help

# Typecheck, test (runs cleanly on fresh clones without runs/), and build the 3D Observatory
cd viewer
npm run typecheck
npx vitest run --maxWorkers=1
npm run build
```

---

## Repository Structure

| Path | Description |
|---|---|
| `eridu/` | Deterministic settlement economy engine, E-10 policy VM (`if`/`for`/`while`/`let`/`try`), wake transport, model backends, and audit journal. |
| `viewer/` | Flagship **ERiDU v11** 3D Civilization Observatory (Preact + Three.js + Vite). `viewer/src/prototype/` uses 100% original procedural 3D assets. |
| `tools/` | Simulation runners (`run_game.py`), offline end-to-end smoke test (`smoke_test.py`), post-agent machine evaluator (`machine_only.py`), live exporter (`live_export.py`), and analysis scripts (`scaling_plot.py`, `score_curves.py`). |
| `docs/` | Specifications (`e11-spec.md`, `economy-spec.md`), design logs, `research-journal.md`, per-model scaling notes, and [`eridu-v11-corpus.json`](docs/eridu-v11-corpus.json) (versioned 98-run / 76-continuation full-series corpus with canonical SHA-256 verification). |
| `tests/` | Engine, E-10 policy language, determinism audit, transport, and backend test suite (`pytest -q`). |
| `schemas/` | JSON schemas for exported run manifests and daily snapshots. |
| `PROVENANCE.md` | Code provenance, procedural asset details, and third-party asset licensing notes (including legacy `?classic=1` KayKit attribution). |

---

## Contributing, Security & License

- **Contributing & Engine Fingerprint Policy:** See [`CONTRIBUTING.md`](CONTRIBUTING.md) (including why `eridu/_SOURCES` files stay frozen to preserve exact `rules_sha256` audit reproducibility).
- **Security & Data Privacy:** See [`SECURITY.md`](SECURITY.md) for the `viewer/data-guard.js` privacy allowlist (`observer/` vs `private/`).
- **License:** Released under the [MIT License](LICENSE). Third-party asset notices are listed in [`PROVENANCE.md`](PROVENANCE.md).

## Citation

Machine-readable citation metadata are included in [`CITATION.cff`](CITATION.cff). If you reference Project ERiDU v11 or its multi-agent autonomous machine benchmark in research or writing:

```bibtex
@misc{bhat2026eridu,
  title  = {Project ERiDU v11: Multi-Agent Civilization Observatory and Autonomous Economic Machines},
  author = {Bhat, Pruthvi},
  year   = {2026},
  note   = {ERiDU v11 castle benchmark (N = 3--20 swarms, Days 1--100 agents + Days 100--400 autonomous policy machines)}
}
```
