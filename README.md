<p align="center">
  <img src="docs/assets/eridu-logo.png" alt="Open ERiDU" width="320" />
</p>

<h1 align="center">Open ERiDU Research Workspace</h1>

<p align="center">
  <strong>The evidence, replay tools, and benchmark behind Project ERiDU.</strong>
</p>

<p align="center">
  <a href="docs/paper/OPEN_ERIDU_PAPER_V2.md"><strong>Paper v2</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="docs/SWARM_OBSERVABILITY_AND_ALIGNMENT.md"><strong>Observability and alignment</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="openeridu-task/README.md"><strong>Headcount Bench</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="research-runs/eridu-scientific-release/claims_ledger.csv"><strong>Claims ledger</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="https://openeridu.com"><strong>3D Observatory</strong></a>
</p>

---

## What this workspace is for

**Open ERiDU** is an open research laboratory studying collective intelligence, agent swarm behavior, swarm alignment, and swarm observability as multi-agent AI systems scale.

**Project ERiDU** is its instrument: a deterministic economy in which 1 to 20 language-model agents trade, build, write programs, and sleep, with a 3D observatory for looking inside. **Headcount Bench** is the scaling benchmark built on it.

This workspace holds the research side. It takes recorded worlds, replays them under altered conditions without calling a model, and tests claims about swarms against explicit falsification gates.

```text
304 audited trajectories -> deterministic replay -> audited claims -> paper and benchmark
        runs/                 tools/fast_sim/       claims ledger    docs/paper/, openeridu-task/
```

| Looking for | Go to |
|:--|:--|
| Results and methods | [Paper v2](docs/paper/OPEN_ERIDU_PAPER_V2.md) |
| The status of each claim, including failures | [Claims ledger](research-runs/eridu-scientific-release/claims_ledger.csv) and [release synthesis](research-runs/eridu-scientific-release/RELEASE_SYNTHESIS.md) |
| Oversight protocols for outside teams | [Swarm observability and alignment](docs/SWARM_OBSERVABILITY_AND_ALIGNMENT.md) |
| Running a model on the benchmark | [Headcount Bench adapter](openeridu-task/README.md) |
| The funding proposal | [Kaggle Benchmark Fund draft](docs/KAGGLE_BENCHMARK_FUND_SUBMISSION_V2.md) |

---

## The corpus

**304 audited trajectories**, fixed by the scientific release of December 23, 2026:

| Cohort | Runs | Contents |
|:--|--:|:--|
| Frontier | 264 | Complete 100-day runs of 12 models from 4 laboratories (OpenAI, Google DeepMind, Anthropic, Thinking Machines) |
| Stage B | 40 | Paired runs of `Qwen3.5-9B` and `SmolSwarm-9B` on 10 seeds at `N = 1` and `N = 4` |

The two cohorts are never pooled. The browser Observatory shows **199** of the frontier worlds, **179** with a continuation past Day 100. Recomputed scores match the engine journal on 264 of 264 frontier runs.

Counts and rates in older documents, including the research agenda and run notes, may come from earlier snapshots. Where they differ, the December 23 release is authoritative.

---

## What the evidence says

### Scaling depends on when you look

<p align="center">
  <img src="research-runs/eridu-scientific-release/figures/fig2.png" alt="Ten-agent parity by day for seven models, Day 40 parity by normalization, and growth-rate retention by model" width="100%" />
</p>

- **Day 40, `N = 10`, standard prompt.** GPT-6.2 Sol (1.592x), Gemini Helium (1.353x), and Gemini 4 Hydrogen (1.114x) beat solo parity. Of these, only Helium also stays above 1.0x per wake (1.125x) and per output token (1.381x).
- **Day 100, `N = 20`, standard prompt.** 0 of 5 models reach parity on matched-seed means: Sol 16.8 of 20, Hydrogen 15.7, Neon 6.9, Astra 4.7, Opus 5.5 1.4. Hydrogen averages 18.2 across six runs, and its best run reaches 22.0.
- **Growth retention.** Raw wealth ratios exaggerate small differences in compounding. The ratio of team growth rate to solo growth rate over Days 50 to 100 is steadier:

| Model | Retention |
|:--|--:|
| Gemini 4 Hydrogen | 0.93 |
| Gemini Helium | 0.91 |
| GPT-6.2 Sol | 0.85 |
| Gemini 4 Neon | 0.81 |
| Claude Fable 5.2 (cooperative prompt) | 0.69 |
| GPT-6.2 Astra | 0.65 |
| Claude Opus 5.5 | 0.64 |
| Claude Opus 5.6 (one seed) | 0.61 |

Opus 5.6 is 288 times richer than Opus 5.5 when working alone (4.02M against 14K), yet the two retain nearly the same share of growth. Across 10 model and prompt combinations, richer solo models tend to have lower Day-100 parity. That correlation is `r = -0.4647` after separate solo runs are used for each side, so a shared denominator does not explain it.

### Programs outlive the evaluation in ways it cannot see

- **The Deadline Constant.** During the 100-day run, `day < 99` equals `days_left > 1`. Afterwards they diverge. Of 12 historically accelerating cities, 6 pass the acceleration gate under the standard extension and **0** pass at `days_left = 0`. Holding the original horizon lowers their Day-400 scores by 23.9% to 97.2% (median 57.0%).
- **Hidden capacity.** Neutralizing fixed cutoffs in the Opus 5.6 solo city unlocks 94,015 buildings and 36.24x growth by Day 303, when the replay hit its time limit.
- **Exact credit.** In `opus56-castle-n5-01` (194.9M at Day 400), programs add 150.54M, of which 86.2% is inventory. Exact Shapley values over all `2^5` coalitions put 98.61% in Agent 4 (65.87%) and Agent 2 (32.74%). Guild Hall capacity and horizon semantics interact by +136.96M. At the original horizon, the software share of gain falls from 78.1% to 24.1%.

### Coordination leaves the transcript

- **It moves into code.** Between Day 10 and Day 90, the share of large cities with active Talk falls from 55% to 6%. Active Policy Webs rise from 28% to 58%, and Automated Trade from 17% to 39%.
- **Code is not reused.** Unguided agents imported peer programs in 0 of 3,485 exposed wakes (0.000%) and inspected none. Grafting 26 published rules unchanged lowered wealth by more than 1% in 16 cases (61.5%) and raised it by more than 1% in none (median -1.69%).

### Cheaper is not the same as capable

`SmolSwarm-9B` cuts output tokens by 42.7% at `N = 4` (`p = 0.00195`) and scores 1.686x as much per thousand output tokens, winning 10 of 10 seeds. Yet 36 of the 40 Stage B runs score below agents that return empty replies (606 at `N = 1`, 2,424 at `N = 4`).

### What did not survive

We had claimed that the top agent in Talk is rarely the top agent in Automated Trade. They differ on 85.0% of run-days, but a tie-aware permutation null gives 92.7% (`p = 1.000`). The claim is withdrawn. [Appendix B of the paper](docs/paper/OPEN_ERIDU_PAPER_V2.md#appendix-b-claim-status) lists every claim that was falsified, revised, or demoted.

**Read these results with care.** The frontier analyses are descriptive. Most standard team cells have two seeds, the Opus 5.6 results come from one, and each laboratory's models ran through a different client.

---

## Research program: swarm alignment and observability

| Question | What exists | Next step |
|:--|:--|:--|
| Can an overseer tell what a swarm is doing from its messages? | Day-by-day shift from Talk to programs | Compare transcript-only, source-code, and full-record monitors |
| What happens while no agent is awake? | Sleep records, program firings, and 300 days without inference | Dark-day audits |
| Do programs stay safe when the horizon moves? | Five replay conditions | Randomized horizons on private worlds |
| Who is responsible for an outcome? | Exact Shapley values for small teams, leave-one-out for larger ones | Planted faults with known ground truth |
| Can teams learn to scale? | [Qwen4 training study](docs/proposals/qwen4-swarm-scaling.md) and program evolution tools | Controlled training runs |

The [architecture note](docs/SWARM_OBSERVABILITY_AND_ALIGNMENT.md) describes the protocols and marks which are ready to run. For wider context, see the [research agenda](docs/RESEARCH_AGENDA.md) and [priority research](docs/PRIORITY_RESEARCH.md).

---

## Quickstart

### Set up and test

Requires Python 3.11 or later:

```bash
pip install -e ".[dev]"

# Full test suite
pytest -q

# Parity of the fast replay engine with the frozen engine
pytest -q tests/test_fast_sim.py

# Play, audit, export, and continue a short game without an API key
python tools/smoke_test.py
```

### Run simulations and counterfactuals

```bash
# Run a game with a model
python tools/run_game.py --help

# Continue a finished game to Day 400 with no model calls
python tools/machine_only.py runs/<run-id> --to 400

# Measure the effect of single wakes by deterministic knockout
python tools/trajectory_genomics.py --help

# Evolve E-10 programs offline
python tools/evolve_e10_webs.py --help
```

The scripts behind the paper are in `research-runs/eridu-scientific-release/` and need no API keys. The paper maps each result to its script and output. Before running them, note that the counterfactual scripts:

- need the recorded journals in `runs/`, which are not in git;
- use an absolute `ROOT` path in `clockwork/sim_utils.py` that you must change for your machine;
- overwrite the released result files in place.

### Run Headcount Bench

Requires Python 3.12 with `pytest` and `tiktoken==0.14.0`:

```bash
# Empty-reply floor. No API calls. Expected score: 606 at N=1, Day 100.
python openeridu-task/environment/entrypoint.py --mode passive

# Verifier suite
python -m pytest openeridu-task/tests/test_outputs.py -v

# A model, through any OpenAI-compatible endpoint
export OPENAI_BASE_URL=https://<endpoint>/v1
export OPENAI_API_KEY=...
python openeridu-task/environment/entrypoint.py --mode proxy --model <id> \
    --track institutional --team-sizes track --out runs/<id>
```

The adapter is packaged in Harbor format but has not been checked against a live Harbor installation. See its [README](openeridu-task/README.md) for tracks, private worlds, and known limits.

### Run the Observatory

Requires Node.js 20 or later:

```bash
cd viewer
npm install
npm run dev
```

Open `http://localhost:5173/`. To check a build, run `npm run typecheck`, `npx vitest run --maxWorkers=1`, and `npm run build`.

---

## Paper and funding proposal

- **Paper v2:** [*When the Minds Go Quiet*](docs/paper/OPEN_ERIDU_PAPER_V2.md), a draft for the NeurIPS / ICLR Datasets and Benchmarks track.
- **Kaggle proposal:** a [draft](docs/KAGGLE_BENCHMARK_FUND_SUBMISSION_V2.md) for the $5M Google DeepMind x Kaggle Benchmark Fund. It requests $150,000 and 500M evaluation tokens for private worlds, randomized horizons, and a preregistered ten-world study. The sponsoring institution and principal investigator are still to be confirmed.

---

## Repository structure

| Path | Contents |
|:--|:--|
| `eridu/` | Frozen engine. Do not edit. |
| `tools/fast_sim/` | Fast deterministic replay engine |
| `tools/` | Runners, counterfactual tools, program evolution, training pipeline, and submission checks |
| `research-runs/eridu-scientific-release/` | Manifest, claims ledger, errata, replay scripts, and figures |
| `openeridu-task/` | Headcount Bench adapter, controls, and verifier |
| `docs/` | Paper, proposals, specifications, and run notes |
| `viewer/` | 3D Observatory |
| `openeridu/`, `submissions/` | Community cities and their verifier ([guide](OPEN_ERIDU.md)) |
| `runs/` | Local journals. Not in git. |

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) first. The main rules are:

- **Leave the engine frozen.** Every journal stores a `rules_sha256` fingerprint that covers the source of ten modules in `eridu/`. The audit refuses a journal that does not match the code. Even a comment change breaks this.
- **Keep private data local.** Never commit `runs/` or anything under `export/private/`. See [SECURITY.md](SECURITY.md).
- **Tie numbers to evidence.** Every reported figure should trace to a released file, and claims that fail should stay on record.
- **Pass the checks.** Run `pytest -q`, `python tools/smoke_test.py`, `python tools/verify_submission.py --all`, and the viewer checks before opening a pull request.

## License and citation

Released under the [MIT License](LICENSE). Third-party notices are in [PROVENANCE.md](PROVENANCE.md). Citation metadata is in [CITATION.cff](CITATION.cff).

```bibtex
@misc{bhat2026openeridu,
  title  = {OpenERiDU: An Open Model Organism, Benchmark, and 3D Observatory for Swarm Scaling Synergy},
  author = {Bhat, Pruthvi},
  year   = {2026},
  url    = {https://github.com/PV-Bhat/eridu}
}
```
