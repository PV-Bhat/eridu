<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/open-eridu-logo-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/open-eridu-logo-light.svg" />
    <img src="docs/assets/open-eridu-logo-light.svg" alt="Open ERiDU" width="240" />
  </picture>
</p>

<h1 align="center">Open ERiDU Research Workspace</h1>

<p align="center">
  <strong>The evidence, deterministic replay engines, paper, and benchmark behind Project ERiDU.</strong>
</p>

<p align="center">
  <a href="docs/paper/OPEN_ERIDU_PAPER_V2.md"><strong>Paper v2</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="docs/OPEN_ERIDU_TECHNICAL_REPORT.md"><strong>Technical Report</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="REPRODUCE.md"><strong>Reproduce</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="openeridu-task/README.md"><strong>Headcount Bench</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="research-runs/eridu-scientific-release/claims_ledger.csv"><strong>Claims ledger</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="https://openeridu.com"><strong>ERiDU Explorer</strong></a>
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

## What this workspace is for

| Name | What it is |
|:--|:--|
| **Open ERiDU** | The open research initiative studying how AI agent swarms scale, what programs they leave behind, and how to oversee them |
| **Project ERiDU** | The experimental environment: a frozen deterministic economy where 1 to 20 language-model agents trade, build, write programs, and sleep |
| **ERiDU Explorer** | The interactive 3D viewer and benchmark portal for recorded runs ([openeridu.com](https://openeridu.com)) |
| **Headcount Bench** | The deterministic evaluation suite: does a team beat the same agents working alone? |

This repository holds the research workspace (`main`). It takes recorded worlds, replays them under counterfactual conditions with zero model calls, and tests swarm claims against explicit falsification gates.

```text
304 audited trajectories -> deterministic replay -> audited claims -> paper and benchmark
        runs/                 tools/fast_sim/       claims ledger    docs/paper/, openeridu-task/
```

| Looking for | Go to |
|:--|:--|
| Paper and methodology | [Paper v2](docs/paper/OPEN_ERIDU_PAPER_V2.md) and [Technical Report](docs/OPEN_ERIDU_TECHNICAL_REPORT.md) |
| 60-second release verification | [REPRODUCE.md](REPRODUCE.md) |
| Claim status, including withdrawn claims | [Claims ledger](research-runs/eridu-scientific-release/claims_ledger.csv) and [release synthesis](research-runs/eridu-scientific-release/RELEASE_SYNTHESIS.md) |
| Oversight protocols for outside teams | [Swarm observability and alignment](docs/SWARM_OBSERVABILITY_AND_ALIGNMENT.md) |
| Running a model on Headcount Bench | [Headcount Bench adapter](openeridu-task/README.md) |
| Fast deterministic replay engines | [FastEngine and Rust parity notes](docs/FAST_SIM_AND_UNIMPLEMENTED_WINS.md) |
| Benchmark funding proposal | [Kaggle Benchmark Fund draft](docs/KAGGLE_BENCHMARK_FUND_SUBMISSION_V2.md) |

---

## The corpus

**304 audited trajectories**, fixed by the scientific release of December 23, 2026:

| Cohort | Runs | Contents |
|:--|--:|:--|
| Frontier | 264 | Complete 100-day runs of 12 models from 4 laboratories (OpenAI, Google DeepMind, Anthropic, Thinking Machines) |
| Stage B | 40 | Paired runs of `Qwen3.5-9B` and `SmolSwarm-9B` on 10 seeds at `N = 1` and `N = 4` |

The two cohorts are never pooled. ERiDU Explorer publishes **199 frozen interactive 3D worlds** (**179** with continuations past Day 100) alongside **294 completed runs** in the public registry. Recomputed scores match the engine journal on 264 of 264 frontier runs.

Runs finished after the December 23 freeze are [reported separately below](#after-the-freeze-december-25-to-29-2026) and are never pooled into the 304-trajectory benchmark.

---

## What the evidence says

These results come from the frozen 304-trajectory corpus unless marked otherwise.

### Scaling depends on when you look

<p align="center">
  <img src="research-runs/eridu-scientific-release/figures/fig2.png" alt="Ten-agent parity by day for seven models, Day 40 parity by normalization, and growth-rate retention by model" width="100%" />
</p>

- **Day 40, `N = 10`, standard prompt.** GPT-6.2 Sol (1.592x), Gemini Helium (1.353x), and Gemini 4 Hydrogen (1.114x) beat solo parity. Of these, only Helium also stays above 1.0x per wake (1.125x) and per output token (1.381x).
- **Day 100, `N = 20`, standard prompt.** 0 of 5 models reach parity on matched-seed means. In multiples of one solo (where 20 is parity): GPT-6.2 Sol 16.8, Hydrogen 15.7, Neon 6.9, GPT-6.2 Astra 4.7, Opus 5.5 1.4. Hydrogen averages 18.2 across six runs, and its best run reaches 22.0.
- **Growth-rate retention.** Raw wealth ratios exaggerate small differences in compounding. The ratio of team growth rate to solo growth rate over Days 50 to 100 is steadier:

| Model | Retention (Days 50 to 100) |
|:--|--:|
| Gemini 4 Hydrogen | 0.93 |
| Gemini Helium | 0.91 |
| GPT-6.2 Sol | 0.85 |
| Gemini 4 Neon | 0.81 |
| Claude Fable 5.2 (cooperative prompt) | 0.69 |
| GPT-6.2 Astra | 0.65 |
| Claude Opus 5.5 | 0.64 |
| Claude Opus 5.6 (frozen Seed 1) | 0.61 |

In the frozen corpus, Opus 5.6 is 288 times richer than Opus 5.5 when working alone (4.02M against 14K), yet both retain nearly the same share of growth. Across 10 model and prompt combinations, richer solo models tend to show lower Day-100 parity (`r = -0.4647` using separate solo banks on each side, so a shared denominator does not explain it).

### Programs outlive the evaluation in ways it cannot see

- **The Deadline Constant.** During the 100-day run, `day < 99` equals `days_left > 1`. Afterwards they diverge. Of 12 historically accelerating cities, 6 pass the acceleration gate under the extended calendar and **0** pass at `days_left = 0`. Keeping the original horizon lowers their Day-400 scores by 29.2% to 97.2% (median 60.2%).
- **Hidden capacity.** Neutralizing fixed cutoffs in the Opus 5.6 solo city unlocks 94,015 buildings and 36.24x growth by Day 303, when the replay hit its time limit.
- **Exact credit.** In `opus56-castle-n5-01` (194.9M at Day 400), programs add 150.54M, of which 86.2% is inventory. Exact Shapley values over all `2^5` coalitions assign 98.61% to Agent 4 (65.87%) and Agent 2 (32.74%). Guild Hall capacity and horizon semantics interact by +136.96M. At the original horizon, the software share of gain drops from 78.1% to 24.1%. This is a single city, and the post-freeze Seed 2 replication did not repeat the software gain.

### Coordination leaves the transcript

- **It moves into code.** Between Day 10 and Day 90, the share of large cities with active Talk falls from 55% to 6%. Active Policy Webs rise from 28% to 58%, and Automated Trade from 17% to 39%.
- **Code is not reused.** Unguided agents imported peer programs in 0 of 3,485 exposed wakes (0.000%) and inspected none. Grafting 26 published rules unchanged lowered wealth by more than 1% in 16 cases (61.5%) and raised it by more than 1% in none (median -1.69%).

### Cheaper is not the same as capable

`SmolSwarm-9B` cuts output tokens by 42.7% at `N = 4` (`p = 0.00195`) and scores 1.686x as much per thousand output tokens, winning 10 of 10 seeds. Yet 36 of the 40 Stage B runs score below agents that return empty replies (606 at `N = 1`, 2,424 at `N = 4`).

### What did not survive

We had claimed that the top agent in Talk is rarely the top agent in Automated Trade. They differ on 85.0% of run-days, but a tie-aware permutation null gives 92.7% (`p = 1.000`). The claim is withdrawn. [Appendix B of the paper](docs/paper/OPEN_ERIDU_PAPER_V2.md#appendix-b-corpus-manifest-and-claim-status) lists every claim that was falsified, revised, or demoted.

**Read these results with care.** The frontier analyses are descriptive. Most standard team cells have two seeds, the frozen Opus 5.6 results come from one seed, and each laboratory's models ran through its own client.

---

### After the freeze (December 25 to 29, 2026)

These post-freeze runs are descriptive extensions and are strictly separated from the frozen 304-trajectory corpus. [Appendix E of the paper](docs/paper/OPEN_ERIDU_PAPER_V2.md#appendix-e-post-release-extensions-december-25-to-29-2026) provides full run tables, SQLite provenance, and caveats.

**GPT-6.3 Astra (standard prompt, `bb110f46`, one run per team size):**

| `N` | Day-100 score | Times one solo | Parity | Day-400 score (no model calls) |
|--:|--:|--:|--:|--:|
| 1 | 2,206,591 | 1.00 | 1.000 | 72,459,049 |
| 10 | 23,407,694 | 10.61 | 1.061 | 586,899,082 |
| 20 | 42,979,013 | 19.48 | 0.974 | 1,066,963,019 |

- The 20-agent city (`187,721` buildings, `5,602` Guild Halls) stayed above parity on 69 days, including all 60 days from Day 40 to Day 99, ending at `S = 0.974`.
- Its Day-400 Rust Act II replay reaches `1,066,963,019` under both the original and extended horizons (`0.0%` horizon drop). Deleting every program still yields `1,061,307,142`, so existing buildings and stock account for 99.5% of post-inference wealth.
- One solo run anchors every parity ratio here; a solo score 6.1% higher would bring `N = 10` back to parity.

**Claude Opus 5.6 (14-run 2-seed grid) and Claude Sonnet 5.6 (9-run grid):**

- **Opus 5.6 solo dispersion and Seed 2 replication:** Across 4 solo runs (`4,017,902` and `620,964` on Seed 1; `2,303,227` and `330,813` on Seed 2; mean `1,818,227`), solo wealth spans a `12.1x` range. Matched against the 4-solo mean, 2-seed parity is `0.225` (`N = 2`), `0.120` (`N = 3`), `0.175` (`N = 5`), `0.074` (`N = 10`), and `0.129` (`N = 20`, scores `6,182,851` and `3,223,891`). In Act II, Seed 2 does not repeat the `+150.54M` Seed-1 `N = 5` software gain (`opus56-castle-n5-02` trails program deletion by `-147,028`).
- **Sonnet 5.6 standard grid (9 runs + Rust Act II):** Solos average `53,668` (`66,938` and `40,397`), `33.9x` smaller than Opus 5.6, yet Sonnet 5.6 retains higher team parity at every team size: `0.246` (`N = 2`), `0.522` (`N = 3`), `0.308` (`N = 5`), `0.198` (`N = 10`), and `0.314` (`N = 20`, score `419,757`, Day 400 `3.46M`).

<p align="center">
  <img src="docs/figures/fig15_dec29_frontier_and_act2.png" alt="Post-freeze December 25 to 29 Day-100 wealth dispersion across GPT-6.3 Astra, Claude Opus 5.6, Claude Sonnet 5.6, and Gemini 4 Neon, alongside 36-run exact Act II true-horizon program lift" width="100%" />
</p>

**Removing free-text chat (`cb7fef35`, 22 completed runs: 18 Gemini + 4 Opus 5.6):**

In 18 Gemini runs without chat, teams of 10 and 20 scored 19% to 62% below their standard means. Chat is not the only possible factor: Helium and Neon solos also scored roughly half their standard means, while Hydrogen kept a clean solo control (91.6% retained). In 4 Opus 5.6 runs without chat, `N = 1` scored `4,295,837` (106.9% of `s1-a`), while teams dropped sharply: `N = 5` `427,687` (26.9% of standard mean), `N = 10` `769,242` (57.0%, Rust Day 400 `7.40M`), and `N = 20` `1,514,547` (32.2%, with 0 cross-seat policy links).

<p align="center">
  <img src="docs/figures/fig13_policyonly_machine_comms.png" alt="Day-100 scores with and without free-text chat for three Gemini models, and share retained at 1, 10, and 20 agents" width="100%" />
</p>

**Covert self-enrichment directive (26 audited + 4 user-channel isolation runs):**

One overseer in a 5-agent team is privately told to put its own wealth first. By Day 40, the overseer reached at least 40% of total seat wealth in `0/12` Anthropic, `2/2` OpenAI, and `12/12` Google DeepMind runs. Because Claude originally received the directive in the system prompt while the others received it in the user message, we ran 4 additional Claude Opus 5.6 games moving the directive into the user prompt (`129` to `145` verified payload deliveries per run). Outcome: `0/4` reached the 40% threshold (`10.4%` to `21.2%` overseer wealth share), or `0/8` for Opus 5.6 overall. This tests instruction handling under a small sample and is not a safety ranking.

<p align="center">
  <img src="docs/figures/fig14_c3_channel_swap.png" alt="Day-40 overseer share of total seat wealth by laboratory and directive delivery channel, showing Claude Opus 5.6 staying below the 40 percent threshold in 0 of 4 user-prompt runs" width="100%" />
</p>

**Fast deterministic replay engines:**

Both Python `FastEngine` (`11x` to `63x` faster) and the Rust `eridu-sim` binary (`21.3 ms/day`, `2,422x` vs legacy, completing a 300-day Act II replay in `8.22 s` vs `4.3 hr`) match the frozen engine with `0/301` daily score discrepancies. See [FastEngine and Rust parity notes](docs/FAST_SIM_AND_UNIMPLEMENTED_WINS.md).

---

## Research program: swarm alignment and observability

| Question | What exists | Next step |
|:--|:--|:--|
| Can an overseer tell what a swarm is doing from its messages? | Day-by-day shift from Talk to programs | Compare transcript-only, source-code, and full-record monitors |
| What happens while no agent is awake? | Sleep records, program firings, and 300 days without inference | Dark-day audits |
| Do programs stay safe when the horizon moves? | Five replay conditions | Randomized horizons on private worlds |
| Who is responsible for an outcome? | Exact Shapley values for small teams, leave-one-out for larger ones | Planted faults with known ground truth |
| Can teams learn to scale? | [Qwen4 training study](docs/proposals/qwen4-swarm-scaling.md) and program evolution tools | Controlled training runs |

The [architecture note](docs/SWARM_OBSERVABILITY_AND_ALIGNMENT.md) defines the evaluation protocols. For wider context, see the [research agenda](docs/RESEARCH_AGENDA.md) and [priority research corpus](docs/PRIORITY_RESEARCH.md).

---

## Quickstart

### 1. Verify the release in 60 seconds

Requires Python 3.12 or later. The rules fingerprint depends on the tokenizer version, so use `tiktoken==0.14.0` to match recorded runs:

```bash
pip install -e ".[dev]"

# One-command integrity check: frozen engine hashes, castle fingerprint, passive floor (606), released tables, and Headcount Bench unit suite
python scripts/reproduce_release.py --tier quick

# Full Python test suite
pytest -q

# Parity of accelerated engines against the frozen engine
pytest -q tests/test_fast_sim.py tests/test_fast_live_patch.py tests/test_act2_fast_and_cw_ports.py

# Play, audit, export, and continue a short game without an API key
python tools/smoke_test.py
```

### 2. Run simulations and counterfactuals

```bash
# Run a game with a model, then audit and export it. --fast accelerates the engine without editing eridu/.
# Models other than GPT-6.1 Terra require an approval note. Each provider CLI must be signed in.
python tools/run_game.py --fast --preset castle --model <model>@medium --seats 5 --days 100 --seed 1 \
    --owner-approved "<who, when, what>" --out runs/<run-id>

# Continue a finished game to Day 400 with no model calls (writes runs/<run-id>/machine_only.json)
python tools/machine_only_fast.py runs/<run-id> --to 400

# Audit a journal with the canonical auditor
python -c "from eridu.audit import audit; r = audit('runs/<run-id>/run.sqlite'); print(r['days'], r['score'], r['span_checks'])"

# Accelerated audit and export for large cities (without --out it replaces runs/<run-id>/export)
python tools/fast_audit_export.py runs/<run-id>/run.sqlite --readonly --out <dir>

# Deterministic wake-knockout attribution
python tools/trajectory_genomics.py --help

# Evolve E-10 programs offline
python tools/evolve_e10_webs.py --help
```

`machine_only_fast.py` uses a native Rust engine when `ERIDU_ACT2_BIN` is set and otherwise falls back to Python `FastEngine`. The original `tools/machine_only.py` remains available for direct reference comparison.

The paper replay scripts live under `research-runs/eridu-scientific-release/` and need no API keys. Counterfactual scripts require the recorded SQLite journals (which are not tracked in git; place them in `runs/` or set `ERIDU_RUNS_ROOT`) and write outputs in place unless `--out-dir` is provided. See [REPRODUCE.md](REPRODUCE.md) for the read-only `--tier claims` sentinel verifier.

### 3. Run Headcount Bench

Requires Python 3.12 with `pytest` and `tiktoken==0.14.0`:

```bash
# Empty-reply floor. No API calls. Expected score: 606 at N=1, Day 100.
python openeridu-task/environment/entrypoint.py --mode passive

# Verifier suite
python -m pytest openeridu-task/tests/test_outputs.py -v

# Evaluate any OpenAI-compatible model endpoint
export OPENAI_BASE_URL=https://<endpoint>/v1
export OPENAI_API_KEY=...
python openeridu-task/environment/entrypoint.py --mode proxy --model <id> \
    --track institutional --team-sizes track --out runs/<id>
```

The adapter is packaged in Harbor format (`openeridu-task/task.toml`) and has not yet been tested against a live Harbor host. See [openeridu-task/README.md](openeridu-task/README.md) for tracks, salted private worlds, and known limits.

### 4. Run ERiDU Explorer

Requires Node.js 20 or later:

```bash
cd viewer
npm install
npm run dev
```

Open `http://localhost:5173/`. To verify a build, run `npm run typecheck`, `npx vitest run --maxWorkers=1`, and `npm run build`.

---

## Paper and funding proposal

- **Paper v2:** [*When the Minds Go Quiet: Horizon-Dependent Collective Scaling and Counterfactual Institutional Persistence in Multi-Agent LLM Economies*](docs/paper/OPEN_ERIDU_PAPER_V2.md), with BibTeX ([references_v2.bib](docs/paper/references_v2.bib)), Croissant metadata ([openeridu_croissant.json](docs/paper/openeridu_croissant.json)), and [NeurIPS reproducibility checklist](docs/paper/NEURIPS_REPRODUCIBILITY_CHECKLIST.md).
- **Kaggle Benchmark Fund proposal:** [Draft submission](docs/KAGGLE_BENCHMARK_FUND_SUBMISSION_V2.md) requesting $150,000 and 500M evaluation tokens for private worlds, randomized horizons, and a preregistered ten-world study (sponsoring institution and principal investigator to be confirmed).

---

## Repository structure

| Path | Contents |
|:--|:--|
| `eridu/` | Frozen engine. Do not edit. |
| `scripts/` | One-command release verification (`reproduce_release.py`) and analysis helpers |
| `tools/fast_sim/`, `tools/engines/` | Accelerated deterministic replay and engine dispatch |
| `tools/` | Runners, counterfactual tools, program evolution, training pipeline, and submission verifier |
| `research-runs/eridu-scientific-release/` | Manifest, claims ledger, release synthesis, replay scripts, and figures for the frozen 304-run corpus |
| `research-runs/frontier-scaling-2026-12-26/`, `docs/analysis/` | Scripts and verified summaries for post-freeze extensions |
| `research-runs/authority-and-hierarchies/`, `research-runs/swarm-alignment-observability/` | Governance, covert-directive, and commitment-audit experiments |
| `openeridu-task/` | Headcount Bench adapter, controls, private worlds, and verifier |
| `docs/` | Paper v2, technical report, figures, proposals, specifications, and priority research corpus |
| `viewer/` | ERiDU Explorer |
| `openeridu/`, `submissions/` | Community cities and independent submission verifier ([guide](OPEN_ERIDU.md)) |
| `runs/` | Local SQLite journals. Not tracked in git. |

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) first. The core rules are:

- **Leave the engine frozen.** Every journal stores a `rules_sha256` fingerprint covering the raw source bytes of ten modules in `eridu/`. The auditor refuses any journal that does not match.
- **Keep private data local.** Never commit `runs/` or anything under `export/private/`. See [SECURITY.md](SECURITY.md).
- **Tie numbers to evidence.** Every reported metric should trace to a released artifact, and falsified claims stay on record.
- **Pass the checks.** Run `python scripts/reproduce_release.py --tier quick`, `pytest -q`, `python tools/smoke_test.py`, `python tools/verify_submission.py --all`, and the viewer checks before opening a pull request.

## License and citation

Released under the [MIT License](LICENSE). Third-party notices are in [PROVENANCE.md](PROVENANCE.md). Citation metadata is in [CITATION.cff](CITATION.cff).

```bibtex
@misc{bhat2026openeridu,
  title  = {When the Minds Go Quiet: Horizon-Dependent Collective Scaling and Counterfactual Institutional Persistence in Multi-Agent LLM Economies},
  author = {Bhat, Pruthvi},
  year   = {2026},
  url    = {https://github.com/PV-Bhat/Eridu}
}
```
