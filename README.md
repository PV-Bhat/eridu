<p align="center">
  <img src="docs/assets/eridu-logo.png" alt="Project ERiDU" width="320" />
</p>

<h1 align="center">Open ERiDU · Project ERiDU v12.8.0</h1>

<p align="center">
  <strong>Studying and democratizing collective intelligence. Under standard instructions, twenty AI agents never did the work of twenty.</strong>
</p>

<p align="center">
  <a href="https://openeridu.com"><strong>Live Observatory: openeridu.com</strong></a>
</p>

<p align="center">
  <img src="docs/assets/eridu-hero-banner.jpg" alt="Project ERiDU v11 Mediterranean 3D Civilization Observatory" width="100%" />
</p>

---

## Overview

**Open ERiDU** is an open research platform dedicated to studying and democratizing collective intelligence. **Project ERiDU** (`v12.8.0`, live at [openeridu.com](https://openeridu.com)) is its flagship deterministic benchmark and interactive 3D replay observatory.

In every experiment, a homogeneous swarm of `N ∈ {1, 2, 3, 5, 10, 20}` LLM agents (**199 complete worlds**: `149` standard runs and `50` cooperative `contrib` runs across **9 models** from **4 AI labs**, with `4` incomplete runs excluded) plays the same deterministic settlement economy (`castle` preset). Agents start from bare land, trade goods, publish and import compiled policy programs, construct a 3-tier Sovereign Castle and shared civic monuments, and optimize a **compute-budgeted economy** where thinking itself costs resources.

Each run unfolds in **two acts**:

1. **Act I: AI On (`Days 1 -> 100`):** Agents wake on bounded observation windows, coordinate through direct messages, broadcasts, signals, and a shared code library (`if`, `for`, `while`, `let`, `try` policy programs), and grow the settlement across 100 simulated days.
2. **Act II: AI Off (`Days 101 -> 400`, 0 LLM calls):** At Day 100, **every LLM agent departs permanently** (`tools/machine_only.py`). Across **179 verified continuations**, the simulation continues running strictly on the compiled policy programs, industrial chains, and trader waves the agents engineered, revealing whether the swarm built an **accelerating**, **steady growth**, **decelerating**, **stalled**, or **went backwards** autonomous machine.

---

## Verified Benchmark Corpus (`199` Complete Worlds · `179` Act II Continuations)

All numbers below are computed directly from the frozen benchmark corpus (`199` complete worlds across **9 models** from **4 AI labs**, plus **179** Day `101 -> 400` zero-LLM continuations, and `99` all-4-layer-active run-days across `16` large runs for network divergence), published in `viewer/public/corpus/eridu-all-runs-corpus.json`.

### 1. Matched-Seed Solo-Equivalent Output at `N = 20` (Standard Instructions)

Under standard instructions, **none of the 5 models with matched `N = 1` solo baselines reached `20` solo-equivalents** (pooled matched seeds `{1, 2}`):

| Lab | Model | Solo-Equivalents at `N = 20` | Flagship `N = 20` Run |
|---|---|---:|---|
| **OpenAI** | `GPT-6.2 Sol` | **`16.8`** | `sol-castle-n20-01` |
| **Google DeepMind** | `Gemini 4 Hydrogen` | **`15.7`** (`18.2` across all 6 seeds) | `hydrogen-castle-n20-01` |
| **Google DeepMind** | `Gemini 4 Neon` | **`6.9`** | `neon-castle-n20-01` |
| **OpenAI** | `GPT-6.2 Astra` | **`4.7`** | `astra-castle-n20-02` (Ep. 1 star, `851.68M` on Day 400) |
| **Anthropic** | `Claude Opus 5.5` | **`1.4`** | `opus-castle-n20-01` |

*Qualification:* Under cooperative (`contrib`) instructions (`n = 50` runs), `Gemini 4 Hydrogen` surpasses `1.0x` solo efficiency at `N = 2, 5, 10` in single runs. Small sample cells (`k = 2` vs `k = 10` solo) are explicitly surfaced in the Observatory's `Findings` view.

### 2. Post-Agent Autonomous Continuations (`Days 101 -> 400`, `179` Runs, `0` LLM Calls)

Across **179** evaluated autonomous continuations (`tools/machine_only.py`), cities separate into **five regimes**:

- **Accelerating (`12` runs)** : late-window daily gain expands by `> 50%` over the initial post-shutdown window (peak `189.33x` in `astra-castle-n3-02`; `77.07x` in Episode 1 flagship `astra-castle-n20-02`).
- **Steady growth (`136` runs)** : steady production and trade loops compound along a near-linear trajectory.
- **Decelerating (`26` runs)** : late-window daily gains slow as bottlenecks or input ratios tighten.
- **Stalled (`4` runs)** : daily growth drops `< 0.1%/day` for 10 consecutive days and halts early.
- **Went backwards (`1` run)** : `neon-solo-01-b` peaks on Day 129 and shrinks until halting on Day 139.

| Representative Run | Swarm | Day 100 Score | Final Act II Score | Multiple | Regime |
|---|---|---:|---:|---:|---|
| `astra-castle-n20-02` | `gpt-6.2-astra` (`20 agents`) | `11,050,606` | **`851,680,104`** (`D400`) | **`77.1×`** | Accelerating |
| `astra-castle-n20-01` | `gpt-6.2-astra` (`20 agents`) | `13,780,860` | `519,490,949` (`D400`) | `37.7×` | Steady growth |
| `astra-castle-n3-02` | `gpt-6.2-astra` (`3 agents`) | `1,183,411` | `224,058,891` (`D400`) | **`189.3×`** | Accelerating |
| `sol-castle-n20-01` | `gpt-6.2-sol` (`20 agents`) | `1,395,179` | `25,032,842` (`D400`) | `17.9×` | Accelerating |
| `hydrogen-castle-n20-06` | `gemini-4-hydrogen` (`20 agents`) | `426,962` | `3,321,749` (`D400`) | `7.8×` | Steady growth |
| `neon-castle-n20-01` | `gemini-4-neon` (`20 agents`) | `822,787` | `7,632,333` (`D400`) | `9.3×` | Decelerating |
| `neon-solo-01-b` | `gemini-4-neon` (`1 agent`) | `38,096` | `46,356` (`D139`, peak `D129`) | `1.22×` | Went backwards |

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

- **Works out of the box on a fresh clone (and static Cloudflare Workers hosting at [openeridu.com](https://openeridu.com)):** both `npm run dev` and static builds (`npm run build:cf`) hydrate the complete `199`-world / `179`-continuation benchmark corpus directly into **Findings** (`F`) and CSV/JSON/BibTeX exports.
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
| `docs/` | Specifications (`e11-spec.md`, `economy-spec.md`), design logs, `research-journal.md`, per-model scaling notes, and benchmark corpus archives (`199` complete worlds, `179` Act II continuations). |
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
