# SOTA Literature Survey & Strategic Positioning: ERiDU Swarm-Scaling Post-Training Study (`Qwen4-35B-A3B`)

**Date:** 2026-12-13  
**Scope:** Verified 2024–2026 arXiv, NeurIPS, ICML, ICLR, COLM, AAMAS, TMLR, and major lab technical reports aligned against [qwen4-swarm-scaling.md](qwen4-swarm-scaling.md).

---

## 1. Multi-Agent LLM Scaling Laws (Inference-Time & Swarm Size $N$)

The 2024–2026 literature has moved sharply from early optimism ("more agents = better") to quantitative laws showing **sublinear saturation, coordination tax, and collapse on sequential/stateful tasks**:

| Paper & Venue | Authors / Lab | URL | Task Type & $N$ Range | Key Quantitative Findings |
| :--- | :--- | :--- | :--- | :--- |
| **More Agents Is All You Need** (TMLR 2024) | Li, Zhang, Yu, Fu, Ye (Tencent) | https://arxiv.org/abs/2402.05120 | Independent sampling-and-voting ("Agent Forest") on static QA/math/code | Zero inter-agent communication; gains scale monotonically with $N$ but asymptotically saturate (sublinear compute returns). |
| **Scaling Large-Language-Model-based Multi-Agent Collaboration (MacNet)** (ICLR 2025) | Qian et al. (Tsinghua / Peng Cheng Lab) | https://arxiv.org/abs/2406.07155 | DAG-structured actor–critic refinement; $N$ up to $1,000+$ on static coding/reasoning | Follows a **logistic (saturating) growth** collaborative scaling law; irregular/small-world topologies outperform dense graphs. Not a shared-resource economy. |
| **Why Do Multi-Agent LLM Systems Fail? (MAST)** (2025) | Cemri, Zaharia, Stoica et al. (UC Berkeley) | https://arxiv.org/abs/2503.13657 | 1,600+ traces across 7 MAS frameworks (MetaGPT, ChatDev, AG2, Magentic-One, etc.) | **41%–86.7% failure rates**; 14 failure modes in 3 clusters (41.8% spec/design, 37% misalignment, 21% verification/termination; $\kappa=0.88$). Stronger base models do **not** automatically eliminate coordination breakdown. |
| **How we built our multi-agent research system** (2025) | Anthropic Engineering | https://www.anthropic.com/engineering/multi-agent-research-system | Orchestrator–worker (Opus lead + Sonnet subagents) on open-ended web research | **+90.2%** over single-agent on broad parallelizable research, but consumes **~15× tokens** (strong sublinear token efficiency). |
| **Towards a Science of Scaling Agent Systems** (Dec 2025 / 2026) | Kim, Gu, Park, ..., Althoff, McDuff, Liu (Google Research, DeepMind, MIT) | https://arxiv.org/abs/2512.08296 | 260 configs across 6 agentic benchmarks, 5 architectures (SAS + 4 MAS), 3 frontier families | **+80.8%** on parallelizable Finance-Agent (centralized), but **-39% to -70.0% degradation** on sequential planning; capability saturation past ~45% single-agent accuracy ($\beta = -0.408, p < 0.001$); error amplification **17.2×** (independent) vs **4.4×** (centralized); predictive model picks best topology on **87%** of held-out configs ($R^2 = 0.373\text{–}0.413$). Evaluates **frozen models only**. |
| **Understanding Agent Scaling in LLM-Based Multi-Agent Systems via Diversity** (Feb 2026) | Yang, Qu, Wen, Shi, Wen, Zhang, Wierman, Gu | https://arxiv.org/abs/2602.03794 | Homogeneous vs heterogeneous scaling; introduces effective channels $K^*$ | Correlated homogeneous copies saturate rapidly; **2 diverse agents match or outperform 16 homogeneous agents**. |
| **Scaling Behavior of Single LLM-Driven Multi-Agent Systems** (Jun 2026) | Li, Gu, Cai, Feng (Fudan) | https://arxiv.org/abs/2606.00655 | Homogeneous sequential inter-agent communication (SIMAS) | Non-monotonic diminishing returns driven by coordination overhead vs synergy (not merely long-context limits). |
| **The Ringelmann Effect in Multi-Agent LLM Systems: A Scaling Law for Effective Team Size** (Jun 2026) & **Disjunctive/Compensatory Tasks** (Sep 2026) | Bertalanič & Fortuna (Jožef Stefan Inst.) | https://arxiv.org/abs/2606.02646 & https://arxiv.org/abs/2609.31563 | Debate/voting up to $N=30$ on MMLU-Hard & math | Derives Kish-effect law $R(N) = [1 + c(N-1)N^{-\beta}]^{-1}$ classifying hard-ceiling ($\beta=0$), sublinear ($0<\beta<1$), linear ($\beta\ge 1$). **30 densely debating agents collapse to $N_{\text{eff}} \approx 1.12$**. |
| **Diversity Collapse in Multi-Agent LLM Systems** (Apr 2026) | arXiv:2604.18005 | https://arxiv.org/abs/2604.18005 | Multi-agent ideation & post-training data analysis | Dense communication + authority topologies cause premature convergence/diversity collapse; collapse is embedded in post-training weights, not merely decoding. |

**Takeaway:** Existing scaling-law papers evaluate **frozen off-the-shelf models** and treat sublinear collapse on stateful/sequential tasks as an architectural property rather than testing whether **post-training can shift the scaling exponent $\beta$**.

---

## 2. Post-Training (SFT / RL / Synthetic Traces) for Multi-Agent Coordination

| Paper & Venue | Authors / Lab | URL | Training Method & Base Model | Team Size ($N$) & Generalization Scope |
| :--- | :--- | :--- | :--- | :--- |
| **MALT** (COLM 2025) | Motwani et al. (Oxford, Stanford, MBZUAI, CAIF) | https://arxiv.org/abs/2412.01928 | Tree-search value iteration + preference tuning on Llama-3.1-8B-Instruct | Fixed **3-agent** pipeline (Generator, Verifier, Refiner); +15.66% rel. MATH. **No $N$-scaling curve.** |
| **Multiagent Finetuning** (ICLR 2025) | Subramaniam, Du, Tenenbaum, Torralba, Li, Mordatch (MIT/Harvard/Stanford/Berkeley) | https://arxiv.org/abs/2501.05707 | Independent multi-round SFT of distinct model copies on debate data | Fixed small society; prevents single-agent self-improvement collapse; **no $N$-scaling exponent or OOD $N$**. |
| **SiriuS** (NeurIPS 2025) | Zhao, Yuksekgonul, Wu, Zou (Stanford) | https://arxiv.org/abs/2502.04780 | Experience library + trajectory augmentation + SFT | Fixed small role teams (QA, negotiation). **No scaling-law exponent or OOD team size.** |
| **MAPoRL** (Feb 2025) | Park, Han, Guo, Ozdaglar, Zhang, Kim | https://arxiv.org/abs/2502.18439 | MARL post-co-training with joint verifier rewards over multi-turn discussion | Proves single-agent post-training fails to elicit collaboration; generalizes to unseen domains, **not** unseen team sizes $N$. |
| **AgentNet** (NeurIPS 2025) | Yang et al. | https://arxiv.org/abs/2504.00587 | Decentralized DAG routing + retrieval memory evolution | Evolutionary coordination without weight-level scaling-law post-training. |
| **MARFT** (Apr 2025) | Liao, Wen, Wang, Zhang | https://arxiv.org/abs/2504.16129 | Flex-MG / Flex-POMDP + CTDE PPO-style RL | Evaluates **fixed $N \in \{2, 3, 4\}$** (Duo/Trio/Quad). **No OOD $N$ extrapolation ($N=10 \to 20$).** |
| **MAGRPO** (Aug 2025) | Liu et al. | https://arxiv.org/abs/2508.04652 | Multi-agent extension of GRPO for cooperative writing/coding | Fixed small team sizes; no scaling exponent or resource-cliff OOD test. |
| **CoMAS** & **Multi-Agent Evolve (MAE)** (Oct 2025) | Xue et al. / Chen et al. | https://arxiv.org/abs/2510.08529 & https://arxiv.org/abs/2510.23595 | Self-play / intrinsic interaction rewards (fixed Proposer/Solver/Judge triplet) | Fixed role topology; static reasoning/QA. |
| **MARTI** (ICLR 2026) & **MARTI-MARS²** (Feb 2026) | Zhang et al. (Tsinghua / Shanghai AI Lab) | https://arxiv.org/abs/2602.07848 | Open-source reinforced multi-agent training & tree-search inference | Scales multi-agent search/reasoning RL; fixed workflow/search benchmarks. |
| **Kimi K2.5 / PARL** (Feb 2026) | Moonshot AI | https://arxiv.org/abs/2602.02276 | **Parallel-Agent RL (PARL)**: trainable central orchestrator + frozen subagents | Spawns up to 100+ parallel subagents for **up to 4.5× latency speedup**. Trains a **central boss orchestrator** on parallel tool-search tasks — **not** decentralized peers in a resource-scarce economy, and no $\beta$ shift vs. matched solo control. |
| **SAT (Sequential Agent Tuning)** (AAMAS 2026) | Xie, Xu, Fan, Liu | https://arxiv.org/abs/2605.05216 | Coordinator-free block-coordinate policy updates with KL trust regions | Monotonic improvement & plug-and-play upgrades for fixed team structures. |

**Key Verdict:** Prior multi-agent post-training work demonstrates **vertical lift at fixed small $N \in \{2, 3, 4\}$** or trains a **centralized orchestrator** for parallel latency (Kimi K2.5 PARL). None run a **budget-matched controlled ablation (`Base` vs. `Solo-N1` vs. `Swarm-N10`)** testing whether post-training **tilts the empirical scaling exponent $\beta$** for decentralized homogeneous peers and extrapolates zero-shot across unseen $N \in \{1, 2, 3, 5, 10, 20\}$ past a visibility and compute-budget cliff.

---

## 3. Shared-Artifact / Code-Library Reuse & Stigmergic Swarms

- **Voyager** (Wang et al., 2023, https://arxiv.org/abs/2305.16291): Single-agent executable code skill library.
- **GovSim** (NeurIPS 2024, https://arxiv.org/abs/2404.16698) & **GovSim-SelfGovern** (Sep 2026, https://arxiv.org/abs/2609.22600): Shared-resource commons where executable rules boost abundance survival (52.5%→75.0%) but still collapse under hard resource scarcity.
- **Project Sid** (Altera, 2024, https://arxiv.org/abs/2411.00114): Observational 10–1,000+ frozen agents in Minecraft.
- **Multi-Agent Blackboard** (https://arxiv.org/abs/2510.01285), **CodeCRDT** (https://arxiv.org/abs/2510.18893), **Pressure-Field Stigmergy** (https://arxiv.org/abs/2601.08129), **STORM** (https://arxiv.org/abs/2605.20563), **ToolAtlas** (https://arxiv.org/abs/2607.11126): Asynchronous shared artifacts consistently beat chat pipelines.
- **SwarmWorld** (Pal, Wang, Buehler, Aug 2026, https://arxiv.org/abs/2608.26081): Closest conceptual sibling — homogeneous LLM agents reuse controllers via environmental observation rather than dialogue, but uses **frozen prompted models** with no post-training or token-amortization scaling curve.

**ERiDU's Novel Contribution Here:** Corroborates the 2025–2026 stigmergy wave ($C_{\text{chat}} = -0.086$ vs. public board $+0.106$) while exposing a sharp **behavioral adoption failure (`0 / 98` spontaneous foreign library reuse in frontier LLMs)** and demonstrating how post-training turns $O(N)$ LLM inference burn into $O(1)$ Architect synthesis + $O(N)$ cheap `import`/`sleep` adoption (**superlinear compute scaling**, reversing Anthropic's ~15× token tax).

---

## 4. Exact Scientific White Space & Honest Positioning

### Do NOT Overclaim (Already Established)
1. Frozen LLMs exhibit sublinear scaling / coordination collapse (Kim et al. 2025; Bertalanič & Fortuna 2026; MAST 2025).
2. Stigmergy / shared artifacts beat direct chat (SwarmWorld 2026; CodeCRDT 2025; Blackboard 2025).
3. Small post-trained models can beat larger untrained models at fixed $N$ (MALT, Multiagent Finetuning, MAPoRL, MARFT, MARTI).
4. RL can train a centralized boss to parallelize frozen subagents (Kimi K2.5 PARL 2026).

### Genuinely Novel (Our Exact Research Frontier)
1. **Slope Shift ($\Delta\beta$) Causal Decomposition:** Budget-matched `Base` vs. `Solo-N1` vs. `Swarm-N10` proof that sublinear scaling in stateful multi-agent economies is largely a solo-centric post-training artifact.
2. **Zero-Shot OOD Extrapolation Across Hard Structural Cliffs:** Train strictly at $N=10$, evaluate zero-shot across $N \in \{1, 2, 3, 5, 10, 20\}$ past the `30.2%` roster visibility cliff and `130,000 // N` AST compute-budget cap.
3. **Overcoming `0%` Spontaneous Code-Library Reuse:** Quantitatively converting `0/98` library adoption into active `publish`/`import`/`sleep` amortization for superlinear `Score / 1k tokens` compute scaling.
4. **Mechanistic Diagnosis of Resource-Scarcity Collapse:** Proving mathematically & empirically why cloning solo-optimal strategies (`213k -> 27k/ag`, $\beta_{1..10}=0.314$, `18/20` bankrupt via `open_orders(N) = ceil(N/3)`) collapses while conservation + rescue policies sustain $\beta_{1..20} = 0.998$ (`swarm_zd`) or slash debt `18.0 -> 3.3` (`swarm_l4`).

---

## 5. Publication-Grade Rigor Checklist (Top-Venue Bar)

1. **Fix the Decoding-Regime Confound:** Evaluate **both** `Base (reasoning_effort=medium)` and **`Base-NoThink (effort_mode=none)`** so `Score / 1k tokens` comparisons against direct-JSON SFT LoRAs are 100% apples-to-apples.
2. **Disarm the "Denominator Trick" Critique:** Always report **three co-primary metrics** together: (i) self-normalized $\beta_a$, (ii) **absolute `Score / Agent` across $N \in \{2..20\}$** (where `Arm S-ZD` and `Arm S-L4` beat `Arm C` by `2.1×–4.8×`), and (iii) envelope-normalized ratio $\text{Score}_a(N)/(N\cdot\max_{a'}\text{Score}_{a'}(1))$ + `Score / 1k tokens` compute scaling $\beta_{\text{compute}}$.
3. **Statistical Power (5+ Eval Seeds + Interaction Regression):** Expand locked evaluation from `{1, 2}` to at least **`5` held-out seeds (`{1, 2, 3, 4, 5}`)**, reporting bootstrap 95% CIs on $\beta$ and formal OLS interaction $p$-values for $\Delta\beta = \beta_{\text{Arm S}} - \beta_{\text{Arm C}}$.
4. **Zero-Training Prompted Control (`Arm 0-Prompted`):** Test Base `Qwen4-35B-A3B` given explicit swarm hints in the prompt to cleanly separate **weight-level post-training** from **in-context prompting**.
5. **Anti-Memorization Stress Tests (Eval-Only):** (a) Ad-hoc mixed swarms (20–30% Arm 0/C injected into $N=10$ Arm S), (b) Architect-dropout perturbation at Day 15, and (c) Deep OOD scale point at $N=30$ on 2–3 seeds.
6. **Mechanism Attribution Breakdown:** Report debt rate, AST node-budget truncation rate, foreign Library import rate, DM vs. board message ratio, and Act II (`machine_only --to 400`) persistence alongside every scaling curve.
