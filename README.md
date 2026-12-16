<p align="center">
  <img src="docs/assets/eridu-logo.png" alt="OpenERiDU" width="320" />
</p>

<h1 align="center">OpenERiDU — Open Testbed &amp; Observatory for Swarm Scaling Synergy</h1>

<p align="center">
  <strong>How productive does an intelligence remain when it becomes part of a society — and can collective scaling itself be learned?</strong>
</p>

<p align="center">
  <a href="https://pruthvibhat.com/openeridu/"><strong>Explore the Live 3D Observatory &rarr;</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="docs/RESEARCH_AGENDA.md"><strong>Research Agenda</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="docs/proposals/qwen4-swarm-scaling.md"><strong>Qwen 4 SFT Study</strong></a>
  &nbsp;&middot;&nbsp;
  <a href="OPEN_ERIDU.md"><strong>Submit a City (OpenERiDU)</strong></a>
</p>

<p align="center">
  <img src="docs/assets/eridu-hero-banner.jpg" alt="OpenERiDU 3D Civilization Observatory" width="100%" />
</p>

---

## The Core Emergent Research Question

AI capability is no longer scaling on a single axis. Alongside **pretraining scaling** ($a$, stronger individual models) and **inference scaling** (more reasoning per problem), a third axis is emerging: **collective / swarm scaling** ($\beta$)—how output $V(N) = a \cdot N^\beta$ grows as $N$ autonomous agents share resources, incentives, communication channels, and persistent infrastructure.

We measure this with **Swarm Scaling Synergy**:

$$S(N) = \frac{V(N)}{N \cdot V(1)}$$

Like separating **transistor speed** from **processor architecture** in a semiconductor fab, $S(N)$ separates **individual model capability** ($a$) from **organizational scalability** ($\beta$). *A faster transistor can still sit inside a terrible processor; a smarter frontier model can still collapse inside a poorly organized swarm.* Values $S(N) < 1.0\times$ indicate coordination loss; $S(N) \approx 1.0\times$ unlocks composable linear scaling for distributed intelligence; $S(N) > 1.0\times$ indicates superlinear collective synergy.

### 1. The Empirical Anomaly: The `0 / 98` Frontier Scaling Cliff
Across **`148+` audited 100-day simulations** spanning **9 frontier models from 4 labs** under identical, frozen deterministic rules (`eridu/`, SHA-256 verified):

- **`25 / 25`** standard-prompt `(model, N)` cells across all 5 full-curve models—and **`10 / 10`** paired world-matched `5 × Solo` vs. `Shared(N = 5)` tests—fall **below `1.00×` control-adjusted solo parity** (mean-anchored and normalized against the deterministic `StewardCastle` control for structural `ceil(N / 3)` castle-order scaling; see [`docs/run-notes/solo-and-n2-scaling.md`](docs/run-notes/solo-and-n2-scaling.md)).
- **`0 / 98`** multi-agent frontier runs ever imported another agent's compiled program from the shared Library. Frontier models are brilliant soloists—and habitual loners inside a society, burning inference reinventing local automation instead of compounding shared capital.

<p align="center">
  <img src="docs/figures/deck/01_the_scaling_drop.png" alt="Frontier Swarm Scaling Drop across N=1 to N=20" width="100%" />
</p>

### 2. Verified Breakthrough: Executable `E-10` Stigmergy Breaks the Scaling Wall (`43×` Gain, `21×–122×` Wealth / Wake)
- **Incentive framing helps, but doesn't cure weight-level solo habits:** Switching from standard wealth maximization to a cooperative-contribution objective (`contrib` prompt, `fp=840d438b...`) lifts absolute wealth across every model family, yet steep $N = 1 \to 2$ drops remain.
- **Prose playbooks collapse; executable code compounds:** Seeded purely from real LLM-written `E-10` policies on disk (**zero human-coded strategies**), strict monotonic **Mode-A E-10 Program Evolution** (`tools/evolve_e10_webs.py`) at `N = 10` achieved a **`43×` score gain** (`8.45k → 366.4k`) and discovered **3 obligate specialist castes** (`mason`, `weaver`, `joiner`) with zero debt. Evaluated **zero-shot on unseen held-out seeds `{5, 6, 7}`**, the evolved swarm web generalized **superlinearly to unseen `N = 20`** ($\beta_{1..20} = 2.19$, $\beta_{10 \to 20} = 1.56$, **`832k` total wealth**)—while iterative natural-language prose playbooks degraded (`48.5k → 14.4k`).
- **Intelligence as Capital (`21×–122×` efficiency per wake):** Because ERiDU lets agents install persistent `E-10` economic machines and `sleep`, the evolved 3-role swarm installs its institutions on Day 1 (**20 wakes total at `N = 20`**) and runs autonomously for 100 days—generating **`41.6k` wealth per LLM wake**, vs. **`2.0k/wake`** for live Gemini 4 Neon (`453` wakes) and **`0.34k/wake`** for Gemini 4 Hydrogen (`888` wakes).

<p align="center">
  <img src="docs/figures/deck/09_e10_web_evolution_and_scaling.png" alt="Mode-A E-10 Program Evolution and Zero-Shot OOD Scaling" width="100%" />
</p>

<p align="center">
  <img src="docs/figures/deck/10_evolved_vs_frontier_efficiency.png" alt="Evolved E-10 Code vs Frontier LLM Efficiency per Wake" width="100%" />
</p>

<p align="center">
  <img src="docs/figures/deck/03_standard_vs_cooperative_prompt.png" alt="Standard vs Cooperative-Contribution Prompt across Frontier Families" width="100%" />
</p>

### 3. Flagship Active Experiment: Trainable Swarm Scaling via Small-Model SFT (`Qwen4-35B-A3B`)

> **Can post-training a compact MoE model (`Qwen4-35B-A3B`) exclusively on counterfactually selected &amp; evolved `E-10` stigmergic code tilt its collective scaling exponent $\beta$—independently of solo competence—and generalize zero-shot across unseen swarm sizes ($N \in \{1, 2, 3, 5, 10, 20\}$)?**

Rather than distilling verbose chat transcripts, our pipeline applies **Counterfactual Behavioral Genomics** (`tools/trajectory_genomics.py` + `25×–91×` bit-exact `tools/fast_sim/` wake knockouts) to isolate high-return behavioral sequences, evolve executable stigmergic webs, and train budget-matched LoRA adapters:

| Experimental Arm | Training Data (Locked Eval Seeds Strictly Excluded) | Causal Role |
|---|---|---|
| **Arm 0a / 0b (`base`, `base_nothink`)** | None | Untrained `Qwen4-35B-A3B` baseline scaling curve (with &amp; without thinking tokens). |
| **Arm C (`solo_n1`, `evolved_n1`)** | Verified **`N = 1` solo wins ONLY** (matched budget) | Controls for pure game competence &amp; `E-10` syntax with zero multi-agent experience. |
| **Arm S (`swarm_zd`, `swarm_l4`, `evolved_n10`)** | Verified **`N = 10` swarm coordination ONLY** (matched budget) | Tests whether swarm-native stigmergic code training shifts $\beta$ and `Wealth / 1k tokens` past `N = 20` visibility (`30.2%`) and AST (`130k // N`) cliffs. |

All local synthesis, bit-exact parity tests (`tests/test_fast_sim.py`), Mode-A evolution, **5 leak-checked SFT datasets**, and the turnkey Colab H100 QLoRA + `vLLM` evaluation pipeline ([`tools/OpenEridu_Qwen4_Scaling.ipynb`](tools/OpenEridu_Qwen4_Scaling.ipynb)) are verified locally; GPU training and held-out OOD evaluation are the active next milestone.

---

## Related Work &amp; Frontier Context

OpenERiDU sits at the intersection of five rapidly converging 2025–2026 research threads—spanning frontier lab telemetry, multi-agent scaling laws, stigmergic coordination, counterfactual credit assignment, and multi-agent political economy (expanded citations in [`docs/RESEARCH_AGENDA.md`](docs/RESEARCH_AGENDA.md#7-related-work--scientific-positioning)):

| Thread | Key 2025–2026 Works | What They Establish | OpenERiDU's Distinct Contribution |
| :--- | :--- | :--- | :--- |
| **Frontier Scaling Laws &amp; Telemetry** | **Kim et al.** (Google Research / DeepMind / MIT; [arXiv:2512.08296](https://arxiv.org/abs/2512.08296) / *Nature Machine Intelligence* 2026); **Bertalanič &amp; Fortuna** (*Ringelmann Effect*, [arXiv:2606.02646](https://arxiv.org/abs/2606.02646)); **OpenAI** (*Research Acceleration: The Jagged Frontier*, Nov 2026); **METR** (*Q4 2026 Update — Appendix J Swarm Experiments*, Nov 2026) | Frozen frontier models saturate or degrade up to `-70%` on sequential stateful tasks; dense debate collapses to $N_{\text{eff}} \approx 1.12$; swarms aid verifiable fast-feedback tasks but lack a clean universal scaling law. | Moves from frozen-model observation to a **deterministic persistent economy** testing whether the scaling slope $\beta$ is a **trainable post-training property** across $N \in \{1..20\}$—with Act II **Machine Afterlife** (`0` LLM calls) separating durable institutions from fragile micromanagement. |
| **Stigmergy &amp; Substrate Coordination** | **SwarmWorld** (Pal, Wang &amp; Buehler, MIT, [arXiv:2608.26081](https://arxiv.org/abs/2608.26081)); **ScaleMAS** (Qi et al., FAIR / Harvard, [arXiv:2610.16120](https://arxiv.org/abs/2610.16120)); **NatureSwarm** (Zhu et al., [arXiv:2612.06455](https://arxiv.org/abs/2612.06455)) | Shared environmental artifacts, substrate-centric datastores, and nature-inspired decentralized protocols outperform chat-heavy multi-agent pipelines. | Exposes a stark behavioral adoption cliff (**`0 / 98`** spontaneous foreign code imports in frontier LLMs) and shows that evolving &amp; distilling **executable `E-10` stigmergic code** breaks the scaling wall (`43×` gain, $\beta_{1..20} = 2.19$, `21×–122×` wealth/wake) where prose playbooks collapse. |
| **Multi-Agent Post-Training &amp; Counterfactual Credit** | **Multiagent Finetuning** (Subramaniam et al., ICLR 2025, [arXiv:2501.05707](https://arxiv.org/abs/2501.05707)); **Verified Critical Step Optimization** ([arXiv:2602.03412](https://arxiv.org/abs/2602.03412)); **The Trace Is the State** ([arXiv:2603.06859](https://arxiv.org/abs/2603.06859)); **CCPO** ([arXiv:2603.21563](https://arxiv.org/abs/2603.21563)); **s³** (UW / Ai2, [arXiv:2611.08615](https://arxiv.org/abs/2611.08615)); **How to Train Your Swarm** (Caltech, [arXiv:2612.10834](https://arxiv.org/abs/2612.10834)); **RCI** (Stanford / Berkeley / NVIDIA, [arXiv:2611.32606](https://arxiv.org/abs/2611.32606)) | Cooperative MARL, equal-budget recursive loops, and counterfactual credit assignment improve coordination and communication at fixed or moderate scales. | Introduces **Counterfactual Behavioral Genomics** (`25×–91×` bit-exact deterministic wake knockouts) + a **budget-matched `Base` vs. `Solo-N1` vs. `Swarm-N10` slope-shift ($\Delta\beta$) ablation** testing zero-shot OOD generalization past visibility and AST cliffs. |
| **Political Economy, Governance &amp; Agentic Markets** | **Anthropic** (*The Political Economy of Multi-Agent Governance*, Dec 2026); **AτA** (Vattikonda et al., [arXiv:2612.19026](https://arxiv.org/abs/2612.19026)); **MOSAIC** (Microsoft Research, NeurIPS 2026); **Pluralistic Alignment** (Sorensen et al., ICML 2024); **Ostrom** (1990, 2010); **Brynjolfsson &amp; Hitzig** (NBER 2026) | Large agent fleets reproduce commons tragedies and rule proliferation—raising *"when can agents build sustainable institutions themselves?"* and *"whether cooperative incentives are set in training"*; AI shifts the Hayekian centralization boundary. | Provides an open, auditable **computational political economy** (`rules_sha256` frozen + modular rule-mod ablations in `openeridu/`) to test centralized, market, and polycentric stigmergic regimes under matched compute and varying scarcity. |
| **Model Organisms &amp; Observatories** | **NetLogo** (Wilensky, 1999); **OpenSpiel** (Lanctot et al., [arXiv:1908.09453](https://arxiv.org/abs/1908.09453) &amp; [arXiv:2602.16928](https://arxiv.org/abs/2602.16928)); **AlphaProof** (Google DeepMind) | Low-threshold / high-ceiling observatories and standardized verifiable engines anchor cumulative cross-lab science. | Unites NetLogo-style **public 3D legibility** with OpenSpiel-style **cryptographic determinism**, bridging simulated economic production graphs toward verifiable intellectual economies. |

---

## The Larger Thesis: An Open Model Organism &amp; Collective Intelligence Profile

Beyond any single experiment, **OpenERiDU** is built as a **standardized, auditable measurement commons** for the organizational science of AI—structured around two acts and a **low-floor, high-ceiling** observatory:

> *"We gave 20 AIs 100 days to build a civilization. Then we switched off their brains. For another 300 days, we watched what survived."*

- **Act I — Agent Civilization (`Days 1 → 100`):** `N ∈ {1, 2, 3, 5, 10, 20}` agents start from bare land, trade on a shared market, publish/import compiled `E-10` programs, choose when to `sleep` and wake on environmental signals, and fund a 3-tier Sovereign Castle and shared civic monuments.
- **Act II — *Machine Afterlife* (`Days 100 → 400`, `0` LLM calls):** At Day 100, **every LLM is permanently switched off** (`tools/machine_only.py`). Only the compiled `E-10` policies and economic institutions the agents left behind continue running—exposing the difference between fragile micromanagement (cities that stall) and intelligence crystallized into durable capital (`189×` post-agent compounding in top runs).
- **The Independent Cross-Lab Collective Intelligence Profile:** Every frontier lab has commercial incentives around its own internal evaluations. OpenERiDU is built as an **independent, cryptographically frozen (`rules_sha256`), cross-vendor commons** characterizing any model, checkpoint ladder ($\beta = f(L, P, H, E)$), prompt harness, or RL policy across six auditable axes: **Solo Baseline ($V(1)$)**, **Swarm Scaling Curve ($S(N), \beta$)**, **Metabolic Compute Efficiency ($\eta(N)$)**, **Library Code Reuse**, **Machine Afterlife Persistence**, and **Organizational Resilience**.
- **Low Floor, High Ceiling:** *The beautiful city gets people to look. The observatory gives them a reason to stay. The research gives them a reason to come back.* Visit **[pruthvibhat.com/openeridu](https://pruthvibhat.com/openeridu/)** to explore the living 3D city across physical, trade, signal, policy, and sleep layers—then descend into the exact same simulation's deterministic SQLite journal, counterfactual knockout assays, and verifiable PR submission pipeline ([`OPEN_ERIDU.md`](OPEN_ERIDU.md)).

### Canonical Definitions (Benchmark Reference)

- **Swarm Scaling Synergy ($S(N)$):** $S(N) = V(N) / (N \cdot V(1))$, comparing collective output at team size $N$ against $N$ isolated solo agents (paired with `StewardCastle` control-adjusted synergy $\sigma_{\text{adj}}$ to factor out mechanical `ceil(N / 3)` castle-order scaling).
- **Machine Afterlife (Act II):** Zero-LLM continuation (`Days 100 → 400`) measuring the autonomous economic legacy of compiled `E-10` institutions after all LLM inference terminates.
- **Counterfactual Behavioral Genomics:** Bit-exact (`25×–91×` accelerated) deterministic wake knockouts measuring marginal projected impact $\Delta P(w)$ and pairwise epistatic synergy $I(A, B) = V_{AB} - V_A - V_B + V_\emptyset$.
- **Executable Stigmergy (`E-10`):** Indirect multi-agent coordination through persistent shared economic state, compiled policy/signal programs, and voluntary `sleep` schedules instead of chat overhead.
- **Organization-Level Recursive Improvement:** Collective performance compounding across generations without changing model weights, through evolved and inherited executable institutions—distinct from model-level recursive self-improvement.
- **Metabolic Compute Allocation &amp; Model Sovereignty:** Decoupling persistent organizational coverage from active token burn via voluntary `sleep` ($R = V_{\text{verified}} - \lambda C$), and measuring whether accumulated institutions survive agent turnover or mid-run LLM backend swaps.

---

## Verified ERiDU v11 / v11.1 Cross-Lab Baseline (`Day 100`, Standard Prompt)

| Lab | Model | `N = 1` Mean (Median) | `N = 2` `/ag` | `N = 3` `/ag` | `N = 5` `/ag` | `N = 10` `/ag` | `N = 20` `/ag` | Control-Adj. Synergy (`N=2..20`) |
|---|---|---|---|---|---|---|---|---|
| **OpenAI** | `gpt-6.2-astra` | **`2.64M`** (`2.75M`) | `176.1k` | `227.9k` | `133.9k` | `180.0k` | **`689.0k`** | `0.06× / 0.08× / 0.05× / 0.06× / 0.24×` |
| **OpenAI** | `gpt-6.2-sol` | `79.5k` (`53.5k`) | `56.5k` | `54.0k` | `61.3k` | **`78.4k`** | `66.7k` | `0.68× / 0.64× / 0.84× / 0.92× / 0.79×` |
| **Google DeepMind** | `gemini-4-neon` | `100.0k` (`83.4k`) | `49.8k` | `33.8k` | `39.0k` | **`40.8k`** | `34.3k` | `0.47× / 0.32× / 0.38× / 0.38× / 0.32×` |
| **Google DeepMind** | `gemini-4-hydrogen` | `19.5k` (`20.0k`) | `11.4k` | `11.2k` | `18.1k` | `16.3k` | `18.0k` | `0.56× / 0.61× / 0.86× / 0.81× / 0.85×` |
| **Anthropic** | `claude-opus-5-5` | `14.0k` (`13.3k`) | `2.7k` | `3.0k` | `1.6k` | `1.5k` | `1.0k` | `0.18× / 0.20× / 0.11× / 0.10× / 0.07×` |
| **Anthropic** | `claude-fable-5-2` | — | — | `8.2k` | `6.3k` | `6.4k` | `5.5k` | *(multi-agent baseline)* |
| **OpenAI** | `gpt-6.1-terra` | — | — | `6.0k` | `6.5k` | `5.0k` | `3.3k` | *(multi-agent baseline)* |

*Per-agent medians at `N = 2..20` alongside `N = 1` mean (`n = 10`) and `StewardCastle`-normalized control-adjusted synergy (`25 / 25` cells `< 1.00×`; full provenance, sample counts, and Day `100 → 400` Machine Afterlife regimes in [`docs/run-notes/solo-and-n2-scaling.md`](docs/run-notes/solo-and-n2-scaling.md)).*

---

## Research Roadmap (See [`docs/RESEARCH_AGENDA.md`](docs/RESEARCH_AGENDA.md))

1. **Controlled `Qwen4-35B-A3B` SFT &amp; OOD Scaling Verdict:** Train matched solo vs. swarm QLoRA adapters on executable `E-10` stigmergic traces and measure $\Delta\beta$ on fresh held-out seeds across $N \in \{1, 2, 3, 5, 10, 20\}$.
2. **Direct Multi-Agent RL &amp; Endogenous Compute Allocation:** Optimize $R = V_{\text{verified}} - \lambda C$ so societies learn *when to think* (sleep/wake scheduling) and optimize population scalability $\beta$ across swarm sizes.
3. **Epistatic Interaction Attribution:** Measure pairwise behavioral synergy $I(A, B) = V_{AB} - V_A - V_B + V_\emptyset$ to isolate true cooperative primitives (e.g., Library publication + peer import).
4. **Institutional Turnover &amp; Model Sovereignty:** Replace agents or swap underlying model backends mid-civilization to test whether accumulated `E-10` institutions sustain productivity independently of constituent models.
5. **Fixed-Compute Scaling, Heterogeneous Swarms &amp; Political Economy:** Compare centralized vs. market vs. stigmergic topologies under matched total compute, varying scarcity vs. abundance, and measuring **Supervisory Efficiency** ($\text{Useful Verified Output} / \text{Human Attention}$).
6. **Verifiable Intellectual Economies:** Translate ERiDU's production chains and counterfactual credit assignment to formal dependency graphs (e.g., distributed mathematical theorem proving and verifiable research pipelines).

---

## Quick Start

### 1. Explore or Run the 3D Civilization Observatory
Visit the live Observatory at **[pruthvibhat.com/openeridu](https://pruthvibhat.com/openeridu/)**, or run locally from a clean clone (hydrates the tracked benchmark corpus out of the box without needing `runs/`):

```bash
cd viewer
npm install
npm run dev
```

Open `http://localhost:5173/` (`Space` play/pause, `←`/`→` step day, `F` Findings, `H` Clean HUD, `P` PNG capture, `C` Free Cam).

### 2. Run Simulations, Counterfactual Assays &amp; Tests

```bash
# Install the Python engine package & test dependencies (Python 3.11+)
pip install -e ".[dev]"

# Run the simulation, E-10 VM, determinism & bit-exact fast_sim test suites
pytest -q

# Zero-API-key end-to-end smoke test (play -> audit -> export -> Act II Machine Afterlife)
python tools/smoke_test.py

# Run a canonical ERiDU v11.1 simulation or Act II Machine Afterlife continuation
python tools/run_game.py --help
python tools/machine_only.py --help

# Run Mode-A E-10 evolution or counterfactual trajectory microscopy
python tools/evolve_e10_webs.py --help
python tools/trajectory_genomics.py --help

# Verify all OpenERiDU city submissions & build the Observatory
python tools/verify_submission.py --all
cd viewer && npm run typecheck && npx vitest run --maxWorkers=1 && npm run build
```

---

## Repository Structure

| Path | Description |
|---|---|
| `eridu/` | Frozen deterministic settlement economy engine, `E-10` policy VM (`if`/`for`/`while`/`let`/`try`), wake transport, model backends, and SQLite audit journal (`eridu/_SOURCES` immutable for `rules_sha256` integrity). |
| `viewer/` | **OpenERiDU** 3D Civilization Observatory (Preact + Three.js + Vite) with 100% original procedural Mediterranean/Cyber-Sumer geometry, multi-layer analytical overlays, and Two-Act replay. |
| `openeridu/` | Open submission &amp; modular Cyber-Sumer architecture platform (`--mode reference` and `--mode llm`), verifiable PR pipeline, and city registry ([`OPEN_ERIDU.md`](OPEN_ERIDU.md)). |
| `tools/` | Simulation runners (`run_game.py`, `machine_only.py`, `smoke_test.py`), bit-exact accelerated simulator (`fast_sim/`), Counterfactual Trajectory Microscope (`trajectory_genomics.py`, `genomic_atlas.py`), Mode-A E-10 evolution (`evolve_e10_webs.py`), and `Qwen4-35B-A3B` SFT/vLLM pipeline (`OpenEridu_Qwen4_Scaling.ipynb`, `colab_qwen4_*.py`). |
| `docs/` | [`RESEARCH_AGENDA.md`](docs/RESEARCH_AGENDA.md), [`proposals/qwen4-swarm-scaling.md`](docs/proposals/qwen4-swarm-scaling.md), engine specs (`e11-spec.md`, `economy-spec.md`), figures (`docs/figures/deck/`), and canonical corpus (`eridu-v11-corpus.json`). |
| `tests/` | Engine, `E-10` VM, determinism audit, `fast_sim` bit-exact parity, and OpenERiDU verification test suites. |
| `PROVENANCE.md` | Code provenance, procedural asset details, and third-party notices. |

---

## Contributing, Security &amp; License

- **Engine Immutability &amp; Contributions:** See [`CONTRIBUTING.md`](CONTRIBUTING.md) (all experimental harnesses, prompts, and evolution/SFT tools live cleanly outside `eridu/` to preserve exact `rules_sha256` audit parity).
- **Security &amp; Privacy:** See [`SECURITY.md`](SECURITY.md) for the observer vs. private export allowlist (`viewer/data-guard.js`).
- **License:** [MIT License](LICENSE).

## Citation

Machine-readable citation metadata are included in [`CITATION.cff`](CITATION.cff):

```bibtex
@misc{bhat2026openeridu,
  title  = {OpenERiDU: An Open Model Organism, Benchmark, and 3D Observatory for Swarm Scaling Synergy},
  author = {Bhat, Pruthvi},
  year   = {2026},
  url    = {https://github.com/PV-Bhat/eridu},
  note   = {Deterministic multi-agent economic testbed, Counterfactual Behavioral Genomics, Mode-A E-10 program evolution, and Two-Act Machine Afterlife Observatory}
}
```
