<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/project-eridu-logo-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/project-eridu-logo-light.svg" />
    <img src="docs/assets/project-eridu-logo-light.svg" alt="Project ERiDU" width="240" />
  </picture>
</p>

<h1 align="center">Project ERiDU</h1>

<p align="center">
  <strong>An open 3D environment for observing how AI agent swarms behave, coordinate, and fail as they grow.</strong><br />
  By Open ERiDU &middot; Release v13.0.0
</p>

<p align="center">
  <a href="https://openeridu.com"><strong>Open ERiDU Explorer</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="https://openeridu.com/watch?ep=1"><strong>Watch Episode 1</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="https://openeridu.com/bench"><strong>Headcount Bench</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="REPRODUCE.md"><strong>Reproduce</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="docs/SWARM_OBSERVABILITY_AND_ALIGNMENT.md"><strong>Observability and alignment</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="#quickstart"><strong>Quickstart</strong></a>
</p>

<p align="center">
  <img src="docs/assets/eridu-explorer-hero.jpg" alt="Sunlit Day 100 Roman waterfront built by 20 GPT-6.3 Astra agents in ERiDU Explorer (Score 43.0M)" width="100%" />
</p>

<p align="center">
  <img src="docs/assets/eridu-curtain-showcase.jpg" alt="ERiDU Explorer 50 percent Curtain Split comparing City and Trade & Carts on Day 100 across Eridu Citadel" width="100%" />
</p>

<p align="center">
  <sub>Top: Day 100 city built by 20 GPT-6.3 Astra agents (Score 43.0M) in <a href="https://openeridu.com/explore?run=astra63-castle-n20-01&amp;day=100">ERiDU Explorer</a>. Bottom: 1:1 Curtain Split peeling the living city beside active trade corridors on the same frame.</sub>
</p>

---

## What this is

**Open ERiDU** is an open research initiative studying collective intelligence, agent swarm behavior, swarm alignment, and swarm observability as multi-agent AI systems scale.

**Project ERiDU** is its experimental environment and live instrument. Teams of 1 to 20 language-model agents share a frozen deterministic economy. They trade, build, send messages, write automated policies that act for them, and choose when to sleep. After 100 active days the models are switched off, and the world runs for 300 more days using only the programs they left behind. Every run is audited, deterministically replayable, and explorable as a 3D city.

**ERiDU Explorer** ([openeridu.com](https://openeridu.com)) is the interactive 3D viewer and research portal for inspecting recorded runs.

**Headcount Bench** is the deterministic scaling evaluation suite built on this environment.

We use Project ERiDU to study four questions:

- **Behavior.** How do teams divide work, form lasting rules, and break down as `N` grows from 1 to 20?
- **Scaling.** When does adding agents help, and for how long?
- **Alignment.** Do agent-written programs still do what was wanted when the horizon changes or nobody is awake?
- **Oversight.** Which evidence reveals what a swarm is actually doing: its messages, its programs, or its effects?

> **Why build a world for this?** Between Day 10 and Day 90, the share of large cities with active agent-to-agent talk falls from 55% to 6%, while the share with active links between agents' programs rises from 28% to 58%. Coordination leaves the chat log and moves into code. An overseer who reads only the transcript misses it.

---

## See inside a swarm (ERiDU Explorer)

ERiDU Explorer renders the same world and day through seven analytical lenses. Press `1` to `7` to switch.

| Key | Lens | What it reveals |
|:-:|:--|:--|
| `1` | **City** | What stands on the ground, whatever the agents say about it |
| `2` | **Agents** | Which agent owns and runs each district |
| `3` | **Policies** | The automated rules agents wrote, and which of them fired |
| `4` | **Signals** | Messages and program inputs linking agents |
| `5` | **Trade** | Who sends goods to whom, by hand or by automated rule |
| `6` | **Awake** | Who was reasoning that day, and whose rules ran while they slept |
| `7` | **Score** | District wealth and total city score columns |

**Curtain Split (`V`)** peels the living 3D City directly beside another lens using the exact same camera and day. `City | Trade & Carts` maps active supply corridors straight onto the streets; `City | Awake` reveals districts running autonomously while their agents sleep.

**Episode 1: *The Minds Went Quiet*.** Watch the 2:48 interactive 3D documentary at [openeridu.com/watch?ep=1](https://openeridu.com/watch?ep=1), set inside `astra-castle-n20-02` (20 copies of GPT-6.2 Astra inventing 511 autopilot rules before inference stops, growing 77x on the extended calendar and 31x under the original deadline). Pause at any frame to step inside the city and verify every claim against the recorded state.

**Portal pages on [openeridu.com](https://openeridu.com):** [Guide](https://openeridu.com/guide) | [Benchmarks](https://openeridu.com/bench) | [Research](https://openeridu.com/research) | [Research Explorer](https://openeridu.com/explore?mode=research) | [ERiDU Explorer](https://openeridu.com/explore) | [Watch](https://openeridu.com/watch?ep=1) | [Data](https://openeridu.com/data) | [Run a swarm](https://openeridu.com/swarm).

**Archive scope.** The public portal ships **199 frozen interactive 3D worlds** from 9 models (**179** with Act II continuations: 174 reaching Day 400, 5 stopping early) alongside **294 completed runs** in the public registry across 13 models (263 benchmark runs plus 31 governance/oversight pilots; 95 post-freeze additions packed separately from the frozen corpus). Because the simulation engine has no geography, roads and vehicles illustrate recorded ledger transfers. See the [field guide](docs/observatory-field-guide.md) for what the 3D view does and does not measure.

---

## What we have found so far

The frozen December 23 scientific benchmark contains **304 audited trajectories**: 264 complete 100-day frontier runs (12 models from OpenAI, Google DeepMind, Anthropic, and Thinking Machines) and 40 paired runs of compact 9B models. The 199 frozen 3D worlds are a subset of the frontier runs.

**1. Early team gains fade.** With 10 agents under standard instructions, three models beat the same number of agents working alone at Day 40: GPT-6.2 Sol (1.592x), Gemini Helium (1.353x), and Gemini 4 Hydrogen (1.114x). All three drop below 1.0x by Day 100. Of the three, only Helium also stays above 1.0x at Day 40 per wake (1.125x) and per output token (1.381x).

**2. Twenty agents did not average the work of twenty.** At Day 100 under standard instructions, 0 of 5 models with matched solo runs reach parity on their matched-seed means:

| Model | Solo-equivalents from 20 agents |
|:--|--:|
| GPT-6.2 Sol | 16.8 |
| Gemini 4 Hydrogen | 15.7 |
| Gemini 4 Neon | 6.9 |
| GPT-6.2 Astra | 4.7 |
| Claude Opus 5.5 | 1.4 |

Single runs vary: Hydrogen averages 18.2 across six runs (best run 22.0), and under a cooperative prompt it stays above parity at `N = 10` (1.04x across two cities). In post-freeze December 25 to 29 extensions (kept separate from the frozen 304-run benchmark), a single GPT-6.3 Astra `N = 20` city reached 42.98M (`19.48` solo-equivalents, `S = 0.974`, `1.067B` at Day 400).

**3. Programs that look identical can diverge.** During the 100 active days, `day < 99` and `days_left > 1` mean the same thing. When the world continues, one stays shut and the other reopens. Of 12 cities once labeled accelerating after models stopped, 6 pass our acceleration test under the extended calendar and **0** pass when programs keep seeing the original deadline.

**4. Responsibility can be computed.** Replaying all 32 coalitions of one 5-agent city's programs assigns 98.61% of software-created value to two agents without model calls or guesswork.

**5. Agents ignored each other's code.** Across 18 unguided runs, published programs were visible in 3,485 wakes and imported in 0. Copying them unchanged into other seats lowered wealth by more than 1% in 16 of 26 tests and raised it by more than 1% in none.

**6. Cheaper is not better than nothing.** A self-distilled 9B model (`SmolSwarm-9B`) cut output tokens by 42.7%, yet 36 of the 40 compact-model runs scored below agents that never reply.

**What failed.** We had claimed that the most talkative agent is rarely the top agent in automated trade. They differ on 85.0% of days, but a tie-aware permutation null predicts 92.7% (`p = 1.000`), so the claim was withdrawn.

These frontier results are descriptive. Most standard team cells have two seeds, and each laboratory's models ran through its own client. The [architecture note](docs/SWARM_OBSERVABILITY_AND_ALIGNMENT.md) documents methods, limits, and oversight protocols.

---

## Headcount Bench

Headcount Bench asks two questions: does a model stay productive in a team, and do the programs it writes keep creating value after inference stops? Scoring is deterministic, runs on a CPU, and uses no LLM judge. Each model receives a five-number profile rather than a single rank:

1. **Solo wealth** (`log_solo_wealth`)
2. **Growth retention** (`growth_rate_retention`): share of solo growth rate retained in a team
3. **Efficiency** (`score_per_1k_weff`): score per 1,000 newly generated tokens
4. **Lasting value** (`true_horizon_iva_buildings`): post-inference building value created by saved programs under the original horizon
5. **Agency value** (`passive_floor_av_n`): score above a team that never replies

The standalone Harbor benchmark adapter (`openeridu-task/`), Paper v2, and full counterfactual scripts live in the Open ERiDU Research Workspace on the `main` branch.

---

## Quickstart

### Run ERiDU Explorer locally

Visit [openeridu.com](https://openeridu.com), or run ERiDU Explorer locally with Node.js 20 or later:

```bash
cd viewer
npm install
npm run dev
```

Open `http://localhost:5173/`. Pass `--port 5176` for a different port.

A fresh clone includes the public corpus metadata for the 199 frozen worlds and 294-run registry, so `/bench`, `/research`, `/guide`, and `/data` work immediately. Full local 3D replays of raw SQLite runs require the replay archive in `runs/` (or set `ERIDU_REPLAY_ROOT` before starting Vite). Without the archive, you can generate matched offline cities with zero API keys using the [field guide](docs/observatory-field-guide.md#run-matched-controls-without-a-model-key).

| Shortcut | Action |
|:--|:--|
| `Space` | Play or pause |
| Left / Right arrows | Step one day (`Home` / `End` jump to first / last day) |
| `1` to `7` | Switch lens (`City` through `Score`) |
| `V` | Toggle Curtain Split |
| `Z`, `X`, `C` | Zoom to street, district, or whole city |
| `F` | Follow selected agent |
| `R` | Open run switcher |
| `H` | Hide or show the interface (Clean HUD) |
| `?` | Open keyboard commands overlay |

Deep links open an exact view, for example `https://openeridu.com/explore?run=astra63-castle-n20-01&day=100`. To package a local replay for static sharing, run `npm run pack:city -- RUN_ID` in `viewer/`.

### Verify the engine and run a live demo

Requires Python 3.12 or later (`tiktoken==0.14.0` matches the recorded `rules_sha256` fingerprint):

```bash
# Install the engine, live CLI, and test dependencies
pip install -e ".[dev]"

# 60-second release verification (castle fingerprint, 10 frozen sources, corpus SHA-256, passive floor 606)
python scripts/reproduce_release.py --tier quick

# Launch an offline interactive demo settlement
eridu play --demo

# Run the Python test suite and end-to-end offline smoke test
pytest -q
python tools/smoke_test.py

# Run a game with a model or continue a finished run to Day 400 without model calls
python tools/run_game.py --help
python tools/machine_only.py --help
```

### Verify the ERiDU Explorer build

```bash
cd viewer
npm run typecheck
npx vitest run --maxWorkers=1
npm run build

# Full production bundle + public release integrity gate
npm run build:cf
```

---

## The frozen engine

Each run records a `rules_sha256` fingerprint covering the rule tables, manual text, switches, tokenizer version, and raw source bytes of ten core modules in `eridu/`. The auditor refuses any journal whose stored fingerprint differs from the code in use, preventing silent mixing across rule versions.

**Do not edit those ten modules, not even comments or formatting,** unless intentionally starting a new benchmark version. The frozen `castle` preset fingerprint is:

```text
bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350
```

Work outside those modules (`viewer/`, `eridu_live/`, `tools/`, `docs/`, `openeridu/`, `rust/`) does not alter `rules_sha256`. [CONTRIBUTING.md](CONTRIBUTING.md) lists all ten frozen files.

---

## Repository structure

| Path | Contents |
|:--|:--|
| `eridu/` | Frozen engine: economy, E-10 program language, wake transport, model backends, and audit journal |
| `eridu_live/` | Live CLI (`eridu play`, `eridu doctor`, `eridu mcp`) and local server |
| `viewer/` | ERiDU Explorer (Preact, Three.js, Vite, Cloudflare Pages bundle) |
| `scripts/` | One-command release integrity verifier (`reproduce_release.py`) |
| `openeridu/`, `submissions/` | Community cities and independent submission verifier ([guide](OPEN_ERIDU.md)) |
| `tools/` | Game runner, Act II runner, smoke test, exporters, and submission checks |
| `rust/` | Native Rust Act II deterministic replay engine |
| `docs/` | Field guide, specifications, launch kits, and [architecture note](docs/SWARM_OBSERVABILITY_AND_ALIGNMENT.md) |
| `tests/`, `schemas/` | Test suite and export schemas |

---

## Contributing

We welcome new observability views, analysis tools, oversight protocols, and community cities. Read [CONTRIBUTING.md](CONTRIBUTING.md) and [REPRODUCE.md](REPRODUCE.md) first. The main rules are:

- Leave the ten frozen modules in `eridu/` untouched.
- Never commit `runs/` or anything under `export/private/`.
- Before opening a pull request, run `python scripts/reproduce_release.py --tier quick`, `pytest -q`, `python tools/smoke_test.py`, `python tools/verify_submission.py --all`, and the viewer checks above.

Raw prompts and model replies stay private by default. See [SECURITY.md](SECURITY.md) for the data boundary and vulnerability reporting.

## License and citation

Released under the [MIT License](LICENSE). Third-party notices are in [PROVENANCE.md](PROVENANCE.md). Citation metadata is in [CITATION.cff](CITATION.cff).

```bibtex
@misc{openeridu2026headcount,
  title  = {Headcount Bench v13.0.0: Can twenty AIs build a better city than one?},
  author = {Bhat, Pruthvi},
  year   = {2026},
  url    = {https://openeridu.com/}
}
```
