# OpenERiDU Research Agenda: Trainable Swarm Scaling & the Organizational Science of AI

> **Central Thesis:** As individual intelligence becomes abundant, collective capability is increasingly governed not just by *how smart each model is*, but by **how effectively multiple intelligences organize, coordinate, accumulate executable infrastructure, and allocate compute**. OpenERiDU is an open model organism, measurement standard, and experimental laboratory for studying whether collective scaling itself is a learnable property—and which institutional architectures allow distributed intelligence to scale.
>
> **Owner-Curated Priority Literature:** See [`docs/PRIORITY_RESEARCH.md`](PRIORITY_RESEARCH.md) for the Tier-0 human-selected corpus & Originators Outreach Directory (**`PR-001`–`PR-012`**: Perplexity Hydra 1 Flash · UIUC Agentic Sociology/RELIC · Nonlinearity Autoresearch Scaling · Anthropic Institute Scaling Agents · TextCraft RTS · Letta Horizontal Context Scaling · Caltech CoMO · Princeton ConstructionBench · Judgment Labs × Sail Research · Hugging Face AntBench · Market-Based Post-Training `arXiv:2610.22322` · Hugging Face SmolSwarm).

---

## 1. Three Axes of AI Scaling

Modern AI capability grows along three partly independent axes:

1. **Pretraining Scaling ($a$):** Making an individual model stronger per wake.
2. **Inference Scaling:** Allocating more test-time reasoning to a single problem.
3. **Collective / Swarm Scaling ($\beta$):** Determining how collective output $V(N) = a \cdot N^\beta$ grows as a population of $N$ autonomous agents shares an environment, resources, and persistent infrastructure.

We summarize collective efficiency across population sizes using **Swarm Scaling Synergy**:

$$S(N) = \frac{V(N)}{N \cdot V(1)}$$

- **$S(N) < 1.0\times$ (Sublinear / Process Loss):** Adding agents erodes per-agent output through resource contention, duplicated work, or communication overhead.
- **$S(N) \approx 1.0\times$ (Composable Linear Scaling):** Intelligence becomes modular—new agents can represent new domains, subsystems, or stakeholders without degrading the collective.
- **$S(N) > 1.0\times$ (Superlinear Synergy):** Division of labor, shared executable libraries, and positive externalities make the collective more productive per agent than isolated solo actors.

Crucially, individual capability ($a$) and collective scalability ($\beta$) can diverge sharply. A stronger individual model can suffer steep multi-agent collapse while a weaker model retains a much higher fraction of solo productivity—yet both remain below solo parity under standard prompting. Reporting both **absolute output** and **synergy / compute efficiency** ($\eta(N) = V(N) / \text{Tokens}$) is therefore mandatory.

---

## 2. The Five-Stage Experimental Ladder

Rather than merely observing emergent behavior, OpenERiDU isolates specific causal mechanisms through controlled treatments under a frozen, SHA-256-fingerprinted simulation engine (`eridu/`, `castle` preset):

| Stage | Experimental Treatment | Causal Question Tested | Current Status |
| :--- | :--- | :--- | :--- |
| **1. Baseline Scaling** | Vary population $N \in \{1, 2, 3, 5, 10, 20\}$ across frontier model families under identical rules. | How do current frontier models naturally scale in a persistent, resource-constrained economy? | **Complete** (`241` SQLite journals; `147` complete unguided multi-agent runs across 9 models / 4 labs; `25/25` standard cells sublinear; non-monotone `Astra 6.2` valley `N=2..10 < 1` solo, 2-seed `N=20 = 12.42M`; **`0 / 3,244`** exposed wakes attempted a foreign Library import across `160` seats). |
| **2. Incentive Shaping & Policy-Only Ablation** | Compare standard wealth framing vs. cooperative-contribution (`contrib`, `fp=840d438b...`) and chat-stripped `policyonly` (`sol-policyonly-n5-01`). | Does aligning incentives or stripping chat cure sublinear collapse and wake inflation? | **Active** (`80+` runs). `contrib` is mixed across models (`Neon N=5` `-24.5%` matched; `Hydrogen` solo fell). `Hydrogen contrib` achieves the first frontier output super-parity (`1.28×` at `N=5` [`1.14×` D400], `1.43×` at `N=10`, `1.04×` at `N=20`) yet remains strictly `< 1.00×` per wake (`0.42×` at `N=5`) due to `N=1→2` wake inflation. Stripping chat in `sol-policyonly-n5-01` lifts D100 `+15.95%` (D400 `+34.1%`), cuts wakes `-19.0%`, and more than doubles Act II `IVA` (`33.8%` vs. `15.2%`). |
| **3. Counterfactual Behavioral Genomics** | Apply deterministic wake knockouts via `tools/fast_sim/` (`25×–91×` bit-exact speedup) using scale-invariant relative `\|ΔV_proj\| / V` thresholds. | Which reasoning turns drive takeoff (*exons*), stay near-neutral (*silent*), or harm peers (*deleterious mutations*)? | **Implemented & Threshold-Fixed** (`tools/trajectory_genomics.py`, `tools/genomic_atlas.py`). Uniform-40 bit-exact `N=20` audits reveal a sharp model-tier gradient: `35.0%` of `Sol N=20` wakes exceed `0.5%V` (`75.0% >= 0.1%V`, median `0.231%V`), vs. `12.5%` in `Neon N=20` and `15.0%` in `Opus N=20`. |
| **4. Mode-A E-10 Program Evolution** | Evolve executable E-10 policy+signal webs from real LLM seeds (zero human-coded strategies) under monotonic multi-seed selection at $N=10$ vs. $N=1$ control. | Can evolved executable stigmergic webs transfer zero-shot across unseen population sizes and fresh seeds? | **Audited on 10 Fresh Seeds (`301..310`)** (`~118 min` offline mutator search). 3-caste `Evolve-N10` (`0` debt, `max 4,893 / 6,500` AST nodes) transfers positively per-seat `N=10 → 20` on **`9 / 10` fresh seeds** (median `+71.2%`, $\beta_{10 \to 20} = 1.66$), though restricted $\beta_{3..20} = 0.957$ and solo-evolved `Evolve-N1` (`803k` at `N=20`, $\beta_{3..20} = 1.038$) outperforms `Evolve-N10` (`630k`) at every `N`. On seed-matched `101`, `neon-gen2` overtakes `neon-gen1` at Day 148 (`80.6%` vs. `55.0%` `IVA`). |
| **5. Controlled Small-Model SFT (`Qwen4-35B-A3B`)** | Train budget-matched QLoRA adapters exclusively on executable E-10 stigmergic trajectories (`N=1` solo controls incl. **`Arm C-ZD` `swarm_zd@N=1`** vs. `N=10` swarm arms), then evaluate OOD across $N \in \{1,2,3,5,10,20\}$. | **Is swarm scaling ($\beta$) a trainable property independent of both task competence and teacher strategy class?** | **Ready for GPU** (teacher-confound control `Arm C-ZD` added alongside 5 zero-leakage SFT JSONLs + Colab H100 trainer/vLLM eval harness; aligned with `PR-012` `SmolSwarm` self-distillation). |

### Training Stigmergy Through Executable Code (`E-10`)
A central insight from Stages 2–4 and our **Zero-Policy Act II Counterfactual** is **what to fine-tune**: rather than training small models to imitate verbose natural-language chat or brittle step-by-step micromanagement, we isolate and distill **executable `E-10` policy+signal code**—the durable behavioral sequences that encode division of labor, market pooling, shared library reuse, and voluntary sleep. Stripping `E-10` policies at Day 100 proves that executable institutions—not passive physical capital—drive `63.3%` of Act II compounding in `astra-castle-n20-02`, `80.6%` in `neon-gen2-n10-s101`, and `33.8%` vs. `15.2%` when free-text chat is removed (`sol-policyonly-n5-01`). Training compact models to write scale-invariant `E-10` institutions directly targets *stigmergic coordination* and compute amortization.

---

## 3. Standardized Collective Intelligence Profile

Benchmarking individual models on coding or math reveals solo competence, not how they behave inside an organization. OpenERiDU proposes a multi-dimensional **Collective Intelligence Profile** for any model, checkpoint, or post-training recipe:

1. **Solo Baseline ($V(1)$):** Individual economic competence.
2. **Population Scaling Curve ($S(N), \beta_{1..10}, \beta_{1..20}$):** Full scaling trajectory across $N \in \{1, 2, 3, 5, 10, 20\}$ (capturing non-monotonic cliffs and recovery regimes).
3. **Compute Efficiency ($\eta(N)$):** Verified output per 1k tokens and per LLM wake.
4. **Knowledge Propagation:** Shared Library publication, active foreign code imports, and wake amortization.
5. **Machine Afterlife & Zero-Policy `IVA` (`Days 100 → 400`, 0 LLM calls):** Institutional persistence after all active LLM reasoning is permanently switched off (`tools/machine_only.py`), paired with **Institutional Value-Added (`IVA`)** = $\frac{\text{D400}_{\text{With E-10}} - \text{D400}_{\text{Zero-Policy}}}{\text{D400}_{\text{With E-10}} - \text{D100}}$ to causally separate living executable `E-10` institutions (`10%–82%`) from passive physical capital (`18%–90%`).
6. **Organizational Resilience & Heterogeneity:** Stability under peer disruption, resource shocks, and cross-model collaboration.

Because the engine is frozen and open, frontier labs and academic teams can also test foundational scaling laws—such as whether **pretraining log-perplexity ($L$)** correlates with collective scaling $\beta = f(L, P, H, E)$, or whether $\beta$ is dominated by post-training recipes ($P$), agent harnesses ($H$), and institutional environments ($E$).

---

## 4. Methodological Guardrails for Causal Rigor

To ensure conclusions withstand independent scrutiny, OpenERiDU enforces strict experimental controls:

- **Strict Seed Disjointness:** Any seed used for Gen-0 genomic discovery, playbook synthesis, or Mode-A evolution is permanently moved to development data; final scaling curves are evaluated strictly on fresh, locked held-out seeds.
- **Matched Training & Inference Budgets:** Cross-arm SFT comparisons match assistant training tokens and optimization steps (not just row counts), and evaluate both **equal-agent** and **equal-total-compute** frontiers.
- **Continuous Marginal Attribution:** Counterfactual genomic screens report continuous $\Delta P(w)$ per wake, per agent, and per token alongside thresholded classifications (using *projection-neutral wake* as the formal term for zero-delta turns whose indirect communication value may only appear under adaptive continuation).
- **Separate Causal Regimes:** Machine-only projection ($P_H$), fixed-trajectory replay, and fresh adaptive continuation are tracked and labeled distinctly.
- **Normalized Mechanical Controls:** Deterministic `StewardCastle` baselines separate structural environment mechanics (such as `ceil(N / 3)` open orders and `130,000 // N` daily AST node caps) from behavioral coordination loss, with controlled rule-mod ablations available in `openeridu/`.

---

## 5. Future Research Horizon

Once the controlled `Qwen4-35B-A3B` SFT study establishes whether collective scaling is trainable via distillation, OpenERiDU opens six high-leverage research directions:

### A. Direct Multi-Agent RL & Endogenous Compute Allocation
Move beyond SFT demonstrations to direct reinforcement learning against verifiable economic and compute-budgeted rewards:

$$R = V_{\text{verified}} - \lambda C$$

Because agents control their own `sleep`, wake triggers, and reasoning effort, RL can optimize **metabolic intelligence allocation**—teaching societies *when reasoning has positive marginal value* and when to let compiled E-10 institutions run autonomously. Outer-loop training across varying $N$ directly targets **learning for scalability ($\beta$)**.

### B. Epistatic Interaction Attribution
Extend single-wake knockouts to pairwise and group **epistasis** assays:

$$I(A, B) = V_{AB} - V_A - V_B + V_\emptyset$$

A policy publication wake ($A$) and a peer import wake ($B$) may each appear near-neutral alone yet generate massive surplus together. Interaction attribution systematically isolates true cooperative primitives rather than purely solo moves.

### C. Institutional Continuity, Agent Turnover & Model Sovereignty
Periodically replace individual agents with fresh instances—or swap the underlying model family (e.g., frontier → compact open-weight)—while preserving the civilization's accumulated E-10 policies, signals, and infrastructure. Measuring whether productivity persists or keeps climbing across generations tests **organization-level recursive improvement** and **cognitive portability** (decoupling institutional continuity from any single model provider).

### D. Fixed-Compute Scaling & Supervisory Efficiency
Hold total reasoning tokens fixed while varying population topology ($N = 1$ generalist vs. $N = 20$ specialists waking sparsely on environmental signals), and introduce human-in-the-loop authorization budgets to measure **Supervisory Efficiency**:

$$\text{Supervisory Efficiency} = \frac{\text{Useful Verified Output}}{\text{Human Attention Required}}$$

### E. Scarcity vs. Abundance, Governance & Heterogeneous Swarms
Systematically vary resource scarcity, actual vs. perceived scarcity, observability windows, and institutional topologies (markets vs. central planners vs. stigmergic signals vs. hybrid governance with independent verifier/auditor roles and voting). Testing heterogeneous populations with partially divergent incentives turns OpenERiDU into a computational testbed for **multi-agent political economy**—measuring how much pathological behavior (hoarding, free-riding, rule proliferation, commons exhaustion) stems from agent weights versus environmental scarcity and institutional design.

### F. Transfer to Verifiable Intellectual Economies
Translate ERiDU's production chains, shared code library, and counterfactual credit assignment from simulated goods to **verifiable knowledge economies**—such as distributed formal theorem proving (axioms → lemmas → verified proofs in Lean) or reproducible automated research pipelines—where counterfactual contribution scores which intermediate discoveries unlock the greatest downstream collective progress.

---

## 6. Low Floor, High Ceiling: A Scientific Commons

Like NetLogo for classical agent-based modeling, OpenERiDU deliberately unites two worlds in a single artifact:

- **Low Floor (Public Observatory):** Cities are an emergent phenomenon everyone intuitively understands. Through the live 3D Observatory ([pruthvibhat.com/openeridu](https://pruthvibhat.com/openeridu/)), a student or curious newcomer can watch an agricultural settlement grow into a metropolis, switch off all AI inference at Day 100 to watch the **Machine Afterlife**, and visually grasp why adding more agents can shrink per-agent output.
- **High Ceiling (Reproducible Laboratory):** Underneath the exact same city sits a deterministic SQLite journal, cryptographic `rules_sha256` verification, counterfactual knockout microscopy, and an open framework (`openeridu/`) where any researcher can plug in custom models, prompts, fine-tuned weights, or institutional rules and compare their scaling profile against the public reference archive.

---

## 7. Related Work & Scientific Positioning

OpenERiDU was designed to fill a concrete gap exposed across the 2025–2026 multi-agent literature: **we now have strong evidence that frozen multi-agent LLM systems fail to scale smoothly on stateful tasks, and growing evidence that shared substrates and multi-agent post-training help—yet no open, deterministic model organism cleanly isolates whether collective scaling ($\beta$) itself can be trained via executable stigmergy and evaluated out-of-distribution across structural population cliffs.**

### 7.1 Sublinear Scaling & Coordination Breakdown in Frontier LLMs
Quantitative scaling analyses have converged on a sobering baseline. **Kim et al.** (Google Research, DeepMind & MIT; *Towards a Science of Scaling Agent Systems*, [arXiv:2512.08296](https://arxiv.org/abs/2512.08296), published in *Nature Machine Intelligence* 2026 as *"Capable language models can outgrow the benefits of collaboration"*) evaluated `260` configurations in v3 (expanded from `180` in v1/v2 across 4→6 benchmarks) across five topologies and showed that while parallelizable tasks gain up to `+80.8%`, sequential stateful planning degrades by `-39%` to `-70%` with capability saturation above ~45% single-agent accuracy. **Bertalanič & Fortuna** (*The Ringelmann Effect in Multi-Agent LLM Systems*, [arXiv:2606.02646](https://arxiv.org/abs/2606.02646); follow-up [arXiv:2609.31563](https://arxiv.org/abs/2609.31563)) formalized effective team size collapse, showing 30 densely debating agents collapse to $N_{\text{eff}} \approx 1.12$. Frontier lab telemetry reinforces the same jagged pattern: **Anthropic Institute** (*Evidence from scaling agents at Anthropic*, Dec 2026; [`PR-004`](PRIORITY_RESEARCH.md#pr-004--evidence-from-scaling-agents-at-anthropic-anthropic-institute)) measured Team Scaling Factor $\lambda \in [0.38, 0.91]$ across `43,000` internal agents; **OpenAI** (*Research Acceleration: The Jagged Frontier*, Nov 2026) documented rapid autonomous research gains alongside steep domain asymmetry; and **METR** (*Q4 2026 Capability Update — Appendix J: Swarm Experiments*, Nov 2026) found that swarms lift performance on verifiable fast-feedback tasks but yield neutral or negative effects when agents must self-construct proxy objectives, noting no established universal swarm scaling law. OpenERiDU reproduces this scaling cliff deterministically inside an inspectable economy—uncovering non-monotone valleys (`GPT-6.2 Astra N=2..10 < 1` solo) and output-vs-compute divergence (`Hydrogen contrib` `1.28×` output vs `0.42×` per wake)—and shifts the question from *whether* frozen models fail to *whether post-training can tilt the slope $\beta$*.

### 7.2 From Chat Pipelines to Executable Stigmergy & Shared Substrates
A parallel 2026 wave demonstrates that indirect environmental coordination outperforms conversational overhead. **SwarmWorld** (Pal, Wang & Buehler, MIT, [arXiv:2608.26081](https://arxiv.org/abs/2608.26081)) shows decentralized LLM societies achieving cumulative technological inheritance via persistent environmental artifacts; **UIUC Agentic Sociology / RELIC** (Du & You, [arXiv:2609.32965](https://arxiv.org/abs/2609.32965), [`PR-002`](PRIORITY_RESEARCH.md#pr-002--agentic-sociology-relic--orgbench-uiuc)) shows executable peer governance (`79.1%` CooperBench) outperforming text handover under 100% member turnover (`41.2%` vs `34.6%`); **ScaleMAS** (Qi et al., FAIR / Harvard / Kempner, [arXiv:2610.16120](https://arxiv.org/abs/2610.16120)) replaces agent-centric message passing with substrate-centric linked datastores; and **NatureSwarm** (Zhu et al., [arXiv:2612.06455](https://arxiv.org/abs/2612.06455)) adapts biologically inspired decentralized protocols to large LLM teams. OpenERiDU corroborates this substrate advantage empirically—direct chat correlates negatively (`-0.086`) and hard-stripping chat in `sol-policyonly-n5-01` more than doubles Act II `IVA` (`15.2% → 33.8%`) while lifting Day-100 wealth `+15.95%` and cutting wakes `-19.0%`—while exposing a stark behavioral bottleneck that frozen prompting does not solve: across **`147` complete (`150` all) unguided frontier multi-agent runs**, **`0 / 3,244`** exposed wake prompts across `160` seats ever even attempted to import a peer's visible `E-10` Library entry (vs. `70 / 70` successful imports once reuse instructions were supplied). Through **Zero-Policy Act II `IVA`** (`63.3%` on `astra-n20-02`, `80.6%` on `neon-gen2`) and Mode-A `E-10` evolution (`Evolve-N10` lifting per-seat wealth `N=10→20` on `9/10` fresh seeds `301..310`, median `+71.2%`, alongside strong solo-evolved `Evolve-N1` `803k`), OpenERiDU directly targets **compute-amortized stigmergy** and durable **Act II Machine Afterlife**.

### 7.3 Multi-Agent Post-Training, Counterfactual Credit & Equal-Budget Scaling
Multi-agent post-training has progressed rapidly from **Multiagent Finetuning** (Subramaniam et al., ICLR 2025, [arXiv:2501.05707](https://arxiv.org/abs/2501.05707)) and **Verified Critical Step Optimization** ([arXiv:2602.03412](https://arxiv.org/abs/2602.03412)) to counterfactual credit, self-distillation, market bidding, and cooperative RL frameworks: **The Trace Is the State** ([arXiv:2603.06859](https://arxiv.org/abs/2603.06859)), **Counterfactual Credit Policy Optimization (CCPO)** (Li et al., [arXiv:2603.21563](https://arxiv.org/abs/2603.21563)), **Market-Based Post-Training (MPT)** (Xu, Qi, Kiruga, Lakkaraju & Du, [arXiv:2610.22322](https://arxiv.org/abs/2610.22322), [`PR-011`](PRIORITY_RESEARCH.md#pr-011--market-based-post-training-mpt-society-of-mind-iclr-2027), decentralized turn-bidding beating monolithic RL without a central planner), **s³: Simple Scaling of Swarms via Cooperative Multi-agent RL** (Jha et al., UW/Ai2, [arXiv:2611.08615](https://arxiv.org/abs/2611.08615)), **How to Train Your Swarm (CoMO)** (Wang & Yue, Caltech, [arXiv:2612.10834](https://arxiv.org/abs/2612.10834), [`PR-007`](PRIORITY_RESEARCH.md#pr-007--how-to-train-your-swarm-counterfactual-credit-for-scalable-communication-caltech)), **Recursive Collective Intelligence (RCI)** (He et al., Stanford / Berkeley / NVIDIA / Northwestern, [arXiv:2611.32606](https://arxiv.org/abs/2611.32606)), **Hugging Face SmolSwarm** (Tunstall, Ben Allal, Beeching, Patiño, Dirhoussi & von Werra, Dec 2026; [`PR-012`](PRIORITY_RESEARCH.md#pr-012--smolswarm-learning-to-collaborate-through-self-distillation-hugging-face), self-distilling `Qwen3.5-9B` on `N=4` so `4` trained agents match `16` base agents on AoPS Bench with `4.7×` fewer output tokens [`4.8×` fewer total tokens in the blog]), and **Perplexity Hydra 1 Flash** (Dec 2026; [`PR-001`](PRIORITY_RESEARCH.md#pr-001--hydra-1-flash-asynchronous-multi-agent-rl--team-size-scaling-perplexity), pure async CISPO MARL via rank-32 LoRA on 321B MoE `GLM-5.3-Flash`, scaling WANDR reward from `65.5%` at $K=1$ to `80.6%` at $K=4$ and `87.3%` at $K=16$). OpenERiDU complements these parallelizable regimes with a **sequential, rivalrous, persistent-state economy**, scale-invariant **Counterfactual Behavioral Genomics** (`25×–91×` bit-exact wake knockouts), and a **teacher-controlled `Base` vs. `Solo-N1` vs. `swarm_zd@N=1` vs. `Swarm-N10` slope-shift ($\Delta\beta$) ablation** evaluated zero-shot past hard visibility (`30.2%`) and AST compute (`130,000 // N`) cliffs.

### 7.4 Multi-Agent Political Economy, Governance & Classical Foundations
As agent fleets move into real economic workflows, institutional design becomes first-order. **Anthropic** (*The Political Economy of Multi-Agent Governance*, Dec 2026 — Hall, Wang, Zou, McCain & Ganguli) documented large agent populations reproducing classic political-economy pathologies—tragedy of the commons, rule proliferation, information cascades, and free-riding—explicitly asking *"when can agents build sustainable institutions themselves?"* and observing that *"the incentives that agents respond to might mostly be set in training."* **AτA** (Vattikonda et al., [arXiv:2612.19026](https://arxiv.org/abs/2612.19026), Dec 2026) benchmarks agentic marketplace interactions across heterogeneous principals, while **MOSAIC** (Microsoft Research, NeurIPS 2026) trains adaptive multi-scale inference budget schedulers over long horizons. Conceptually, OpenERiDU connects these modern benchmarks with **Elinor Ostrom**'s polycentric commons governance (1990; *AER* 2010), **Brynjolfsson & Hitzig**'s reappraisal of Hayek (*"AI's Use of Knowledge in Society"*, NBER 2026), **Sorensen et al.** (*A Roadmap to Pluralistic Alignment*, ICML 2024), the **semiconductor fab analogy** separating individual component capability ($a$) from system-level integration and metrology ($\beta$), and the **low-threshold / high-ceiling** scientific commons tradition of **NetLogo** (Wilensky, 1999), **OpenSpiel** ([arXiv:1908.09453](https://arxiv.org/abs/1908.09453); LLM MARL discovery [arXiv:2602.16928](https://arxiv.org/abs/2602.16928)), and formal verification ecosystems like **AlphaProof**.
