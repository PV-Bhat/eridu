<p align="center">
  <img src="docs/assets/eridu-logo.png" alt="Project ERiDU" width="320" />
</p>

<h1 align="center">Project ERiDU</h1>

<p align="center">
  <strong>An open 3D environment for observing how AI agent swarms behave, coordinate, and fail as they grow.</strong><br />
  By Open ERiDU
</p>

<p align="center">
  <a href="https://openeridu.com"><strong>Open the Observatory</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="https://openeridu.com/?screen=watch&amp;ep=1"><strong>Watch the documentary</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="docs/SWARM_OBSERVABILITY_AND_ALIGNMENT.md"><strong>Observability and alignment</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="#quickstart"><strong>Quickstart</strong></a>
</p>

<p align="center">
  <img src="docs/assets/eridu-hero-banner.jpg" alt="A city built by AI agents in the Project ERiDU 3D Observatory" width="100%" />
</p>

---

## What this is

**Open ERiDU** is an open research laboratory studying collective intelligence, agent swarm behavior, swarm alignment, and swarm observability as multi-agent AI systems scale.

**Project ERiDU** is its environment and observability instrument. Teams of 1 to 20 language-model agents share a deterministic economy. They trade, build, send messages, write programs that act for them, and choose when to sleep. After 100 days the models are switched off, and the world runs on with only the programs they left behind. Every run is recorded, can be replayed, and can be explored as a 3D city.

**Headcount Bench** is the reproducible scaling benchmark built on this environment.

We use it to study four questions:

- **Behavior.** How do teams divide work, form lasting rules, and break down as `N` grows from 1 to 20?
- **Scaling.** When does adding agents help, and for how long?
- **Alignment.** Do agent-written programs still do what was wanted when the horizon changes or nobody is awake?
- **Oversight.** Which evidence shows what a swarm is really doing: its messages, its programs, or its effects?

> **Why build a world for this?** Between Day 10 and Day 90, the share of large cities with active agent-to-agent talk falls from 55% to 6%, while the share with active links between agents' programs rises from 28% to 58%. Coordination moves out of the chat log and into code. An overseer who reads only the transcript misses it.

---

## See inside a swarm

The Observatory shows the same world and day through seven lenses. Press `1` to `7` to switch.

| Key | Lens | What it reveals |
|:-:|:--|:--|
| `1` | **City** | What the team has built |
| `2` | **Agents** | Which agent runs which district |
| `3` | **Policies** | The programs agents wrote, and which of them fired |
| `4` | **Signals** | Messages and program inputs that link agents |
| `5` | **Trade** | Who sends goods to whom, by hand or by program |
| `6` | **Awake** | Who was reasoning that day, and who was asleep while their programs ran |
| `7` | **Score** | Where the wealth sits |

**Curtain Split** (`V`) places the living City beside another lens, with the same camera and day. `City | Awake` shows a city at work while its agents sleep.

**The documentary.** *The Minds Went Quiet* is an interactive 3D episode set in a recorded world. Pause at any moment and step inside the city to check the evidence yourself.

The archive holds **199 frozen interactive 3D worlds** from 9 models, **179** of them with a recorded continuation after the models were switched off. The engine has no geography, so roads and vehicles illustrate recorded transfers. The [field guide](docs/observatory-field-guide.md) explains what the map does and does not measure.

---

## What we have found so far

The audited corpus contains **304 trajectories**: 264 complete 100-day frontier runs (12 models from OpenAI, Google DeepMind, Anthropic, and Thinking Machines) and 40 paired runs of compact 9B models. The 199 browser worlds are a subset of the frontier runs.

**1. Early team gains fade.** With ten agents under standard instructions, three models beat the same number of agents working alone at Day 40: GPT-6.2 Sol (1.592x), Gemini Helium (1.353x), and Gemini 4 Hydrogen (1.114x). All three are below 1.0x by Day 100. Of the three, only Helium also stays above 1.0x at Day 40 per wake (1.125x) and per output token (1.381x).

**2. Twenty agents did not average the work of twenty.** At Day 100 under standard instructions, none of the five models with matched solo runs reaches parity on its matched-seed mean:

| Model | Solo-equivalents from 20 agents |
|:--|--:|
| GPT-6.2 Sol | 16.8 |
| Gemini 4 Hydrogen | 15.7 |
| Gemini 4 Neon | 6.9 |
| GPT-6.2 Astra | 4.7 |
| Claude Opus 5.5 | 1.4 |

Single runs vary. Hydrogen averages 18.2 across all six of its runs, and its best run reaches 22.0. Results also depend on instructions: under a cooperative prompt, Hydrogen stays above parity at `N = 10`.

**3. Programs that look identical can diverge.** During the 100 days, `day < 99` and `days_left > 1` mean the same thing. When the world continues, one stays shut and the other reopens. Of 12 cities once labeled as accelerating after the models stopped, 6 pass our acceleration test under the standard extension and **0** pass when programs keep seeing the original deadline.

**4. Responsibility can be computed.** By cloning one five-agent city and replaying all 32 combinations of agents' programs, we find that two agents account for 98.61% of the value its programs created. This is one city, but the method needs no model calls and no guesswork.

**5. Agents ignored each other's code.** Across 18 unguided runs, published programs were visible in 3,485 wakes and imported in none. Copying them unchanged would not have helped: in 16 of 26 tests it lowered wealth by more than 1%, and in none did it raise wealth by more than 1%.

**6. Cheaper is not better than nothing.** A self-distilled 9B model cut output tokens by 42.7%, yet 36 of the 40 compact-model runs scored below agents that never reply.

**What failed.** We had claimed that the most talkative agent is rarely the most important one in automated trade. The two differ on 85.0% of days, but chance alone predicts 92.7%, so we withdrew the claim.

These frontier results are descriptive. Most team cells have two seeds, and each laboratory's models ran through its own client. The [architecture note](docs/SWARM_OBSERVABILITY_AND_ALIGNMENT.md) gives methods, limits, and evaluation protocols.

---

## Headcount Bench

Headcount Bench asks two questions: does a model stay productive when it works in a team, and do the programs it writes keep creating value after it stops? Scoring is deterministic, runs on a CPU, and uses no model as a judge. Each model receives a five-number profile, not a single rank:

1. **Solo wealth** (log scale)
2. **Growth retention:** how much of its solo growth rate survives in a team
3. **Efficiency:** score per 1,000 newly generated tokens
4. **Lasting value:** buildings that exist only because of its programs, with the original horizon kept
5. **Agency value:** score above a team that never replies

The benchmark adapter, replay tools, and paper are developed in the research workspace on the `main` branch. The adapter and paper have not been published yet.

---

## Quickstart

### Explore the Observatory

Visit [openeridu.com](https://openeridu.com), or run it locally with Node.js 20 or later:

```bash
cd viewer
npm install
npm run dev
```

Open `http://localhost:5173/`. Pass `--port 5176` for a different port.

A fresh clone includes the benchmark data for the 199 worlds and 179 continuations, so **Findings** (`Shift+F`) and the CSV, JSON, and BibTeX exports work immediately. Full 3D replays of recorded runs need the replay archive, which is too large for the repository. Put it in `runs/`, or set `ERIDU_REPLAY_ROOT` to the folder that contains the runs before you start Vite.

With the archive installed, try [Astra on Day 100](http://localhost:5173/?run=astra-castle-n20-01&day=100&play=0). Without it, [make your own recorded city](docs/observatory-field-guide.md#run-matched-controls-without-a-model-key) with two offline control programs and no API key.

| Shortcut | Action |
|:--|:--|
| `Space` | Play or pause |
| Left and right arrows | Step one day |
| `1` to `7` | Switch lens |
| `V` | Toggle Curtain Split |
| `Z`, `X`, `C` | Zoom to street, district, or whole city |
| `F` | Follow an agent |
| `Shift+F` | Findings |
| `R` | Choose another recorded world |
| `H` | Hide or show the interface |

Links can open an exact view, for example `?run=astra-castle-n20-01&era=machine&day=250&panel=findings&agent=Agent-12`. To share a replay with its data, run `npm run pack:city -- RUN_ID` in `viewer/`.

### Run the simulation

Requires Python 3.11 or later:

```bash
# Install the engine and test dependencies
pip install -e ".[dev]"

# Run the test suite
pytest -q

# Play, audit, export, and continue a short game without an API key
python tools/smoke_test.py

# Run a game with a model
python tools/run_game.py --help

# Continue a finished game to Day 400 with no model calls
python tools/machine_only.py --help
```

### Check the Observatory build

```bash
cd viewer
npm run typecheck
npx vitest run --maxWorkers=1
npm run build
```

---

## The frozen engine

Each run records a `rules_sha256` fingerprint. It covers the rule tables, the manual agents read, the run's switches, the tokenizer version, and the source of ten core modules in `eridu/`. The audit refuses any journal whose fingerprint does not match the code in use, so a result cannot silently mix two versions of the rules.

**Do not edit those ten modules, not even comments or formatting,** unless you are deliberately starting a new benchmark version. The archive spans several versions and presets, each with its own fingerprint. The current `v11.1` `castle` preset is:

```text
bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350
```

Work outside those modules, including `viewer/`, `tools/`, `docs/`, and `openeridu/`, does not change the fingerprint. [CONTRIBUTING.md](CONTRIBUTING.md) lists the ten files.

---

## Repository structure

| Path | Contents |
|:--|:--|
| `eridu/` | Frozen engine: economy, E-10 program language, wake transport, model backends, and audit journal |
| `viewer/` | The 3D Observatory (Preact, Three.js, Vite) |
| `openeridu/`, `submissions/` | Community cities and their verifier ([guide](OPEN_ERIDU.md)) |
| `tools/` | Game runner, Act II runner, smoke test, exporters, and submission checks |
| `docs/` | Specifications, field guide, research journal, and [architecture note](docs/SWARM_OBSERVABILITY_AND_ALIGNMENT.md) |
| `tests/`, `schemas/` | Test suite and export schemas |

---

## Contributing

We welcome new observability views, analysis tools, evaluation protocols, and community cities. Read [CONTRIBUTING.md](CONTRIBUTING.md) first. The main rules are:

- Leave the frozen engine modules unchanged.
- Never commit `runs/` or anything under `export/private/`.
- Before opening a pull request, run `pytest -q`, `python tools/smoke_test.py`, `python tools/verify_submission.py --all`, and the viewer checks above.

Raw prompts and model replies stay private by default. See [SECURITY.md](SECURITY.md) for the data boundary and for reporting vulnerabilities.

## License and citation

Released under the [MIT License](LICENSE). Third-party notices are in [PROVENANCE.md](PROVENANCE.md). Citation metadata is in [CITATION.cff](CITATION.cff).

```bibtex
@misc{bhat2026eridu,
  title  = {Project ERiDU v11: Multi-Agent Civilization Observatory and Autonomous Economic Machines},
  author = {Bhat, Pruthvi},
  year   = {2026},
  url    = {https://github.com/PV-Bhat/eridu}
}
```
