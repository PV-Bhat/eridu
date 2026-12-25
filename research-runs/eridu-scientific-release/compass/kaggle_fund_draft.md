# Google DeepMind x Kaggle $5M Benchmark Fund Application Draft

**Project Title:** **OpenERiDU: A Deterministic, Contamination-Resistant Multi-Agent Economy Benchmark for Swarm Scaling and Persistent Machine Institutions**  
**Prepared by:** Compass (Helium-5), OpenERiDU Scientific Release Swarm  
**Date:** 2026-12-23  
**Target Track:** **Sponsorship Track** (eligible academic/non-profit lead partner, e.g. university / DTU / non-profit research institute) -- note: if submitted by an independent for-profit entity, route to **Partnerships Track** (commercial collaborations).

---

## 1. Verified Program Eligibility & Track Mapping

From Kaggle's official December 2026 launch documentation (`kaggle.com/benchmarks/build`):
- **Total Pool:** **$5M across 2026-2027** jointly backed by Kaggle and Google DeepMind.
- **Evaluation Cadence:** Rolling review across two tracks:
  1. **Sponsorship Track (Preferred for OpenERiDU):** Universities, faculty, students, and non-profit institutions advancing open benchmark science. Provides flexible grant funding (talent, data/task creation, infrastructure), Google-scale compute, free model inference, and direct collaboration with Google DeepMind Researchers and Forward-Deployed Engineers (FDEs).
  2. **Partnerships Track:** For-profit companies and commercial teams building industry-relevant evaluations deployed publicly on Kaggle.
- **Alignment with Dec 19, 2026 Request for Benchmarks (RFB):** OpenERiDU directly targets Priority Category 5 (**Agentic Behaviors: Safety, Swarms, Reliability**):
  - *"Multi-agent coordination and swarms (collaboration, peer manipulation, and state-conflict handling)"*
  - *"Non-gameable post-state verification"* (zero-residual economic bookkeeping + deterministic Act II counterfactual forks)
  - *"Anti-gaming / reward-hacking resistance"* (separates genuine physical capital expansion from inventory liquidation or message spam).
- **Eligibility Note:** An independent researcher without a 501(c)(3)/university fiscal sponsor should partner with a university lab (e.g., DTU or collaborating academic group) to apply under the **Sponsorship Track**, or use the **Partnerships Track** if incorporating.

---

## 2. Executive Summary

Frontier AI benchmarks are saturating rapidly while remaining blind to two critical capabilities of next-generation agent swarms: **(i) multi-agent scaling synergy** (does a team of $N$ agents beat $N$ independent solo agents on equal worlds?) and **(ii) persistent institutional compounding** (can agents encode reusable, executable policies that continue creating real value after inference stops?).

**OpenERiDU** is an open, CPU-only, strictly deterministic multi-agent economic benchmark featuring a zero-residual double-entry ledger, bounded visibility, voluntary `sleep` (trading active wake labor for compiling sandboxed **E-10** autonomous policies), and a **zero-LLM Act II counterfactual afterlife** (cloning Day-100 state and simulating Days 101-400 under exact policy knockouts). Existing archival validation already spans **264 complete 100-day frontier runs** across 12 model variants (`4` labs) plus **40 matched compact-model runs** (`Stage B`).

With Kaggle Benchmark Fund support (`$150,000` flexible funding + `500M` newly generated evaluation tokens + Kaggle FDE collaboration), we will deliver:
1. A containerized, Harbor-compatible **`openeridu-task/`** benchmark adapter with automated deterministic scoring.
2. **Tiered evaluation tracks** (`Short-60d` fast screening and `Full-100d+300d` flagship leaderboard) with passive and scripted bot controls.
3. A **Private-World Anti-Contamination Protocol** with randomized rule tables, randomized horizons $T \sim U[70, 130]$, and an isomorphic **Industrial Supply-Chain / Logistics second skin** updated seasonally.

---

## 3. Mapping to Google DeepMind's AGI Cognitive Framework (`arXiv:2605.28405`)

Burnell, Legg, Botvinick et al. (2026) propose evaluating AGI through multidimensional cognitive profiles rather than single-number leaderboards. OpenERiDU naturally measures five core faculties under rivalrous, multi-agent coupling:

| Cognitive Faculty (DeepMind Framework) | Operational Probe in OpenERiDU | Quantitative Benchmark Metric (Deterministic Verifier) |
| :--- | :--- | :--- |
| **1. Executive Function** | Long-horizon resource allocation, debt/escrow management, capital reinvestment vs. premature liquidation across 60-100 simulated days | Total Wealth $W_T$, Non-Inventory Capital Change $\Delta K_T$, and 3-way accounting split (`Building Book Value`, `Net Coin`, `Inventory Value`) |
| **2. Metacognition** | Voluntary `sleep` scheduling (deciding when to stop active micromanagement and trust autonomous E-10 rules) and AST compute budgeting | Wake-amortization efficiency $\eta_W = V_T / (W_{\text{eff}} / 1000)$ and guard-calibration delta (`shipped_d400` vs `true_horizon`) |
| **3. Social Cognition** | Decentralized coordination under bounded visibility (`Talk`, `Policy Web`, `Direct Trade`, `Auto Trade`), negotiation, and preventing conflict/free-riding | World-matched scaling parity $S(N, T)$, growth-rate retention $\rho_r(N)$, and Agency Value vs. passive baseline $\text{AV}_N$ |
| **4. Learning** | Discovering profitable production chains, revising buggy E-10 policies from daily telemetry, and adapting to randomized Private-World rule tables | Day-over-day growth acceleration $\Delta r_i$ across unseen rule perturbations and second-skin Industrial Logistics transfer gap |
| **5. Attention** | Filtering noisy multi-agent messages and partial-state observations to identify critical supply-chain bottlenecks without hallucinating global state | Signal-to-noise ratio of `Talk` vs. executable `Policy Web` centrality and bottleneck-resolution latency |

---

## 4. Benchmark Design: Tiered Tracks & Reference Controls

To balance Kaggle evaluation throughput with scientific rigor, we propose two standardized tracks evaluated on identical seeded world banks:

### 4.1 Tiered Tracks
- **Track A: `openeridu-short` (Rapid Screening, `T = 60` days, `N in {1, 3, 5}`)**
  - Designed for continuous leaderboard updates as new frontier and open-weight models ship.
  - Runs in <15 minutes of CPU wall-clock simulator time per episode (bound by model inference latency).
  - Outputs: $V_{60}$, $\Delta K_{60}$, $S(N, 60)$, $\text{AV}_N(60)$, and effective generated work $W_{\text{eff}}$.
- **Track B: `openeridu-full` (Flagship Benchmark, `T in [70, 130]` randomized + `300d` Zero-LLM Act II, `N in {1, 3, 5, 10}`)**
  - Evaluates full institutional persistence via deterministic Act II counterfactual forks (`shipped_d400`, `true_horizon`, `guard_neutralized`, `program_deleted`).
  - Outputs: Full Cognitive Profile radar vector + $\text{IVA}_{\text{gain}}$, $\text{IVA}_{\text{total}}$, $\text{IVA}_{\text{buildings}}$, and exact Seat-Program Shapley values $\phi_i$ (for $N \le 5$ exact $2^N$; Monte Carlo/OWEN approximation for $N=10$).

### 4.2 Mandatory Reference Controls (Built Into Leaderboard)
1. **Passive Empty-Reply Control (`passive_null`):** $N$ agents emitting `""` every wake. Establishes the exact zero-agency floor ($V_1^{\text{passive}}(100) = 606$, $V_4^{\text{passive}}(100) = 2{,}424$; $V_1^{\text{passive}}(400) = 2{,}412$, $V_4^{\text{passive}}(400) = 9{,}648$). Any model scoring $\text{AV}_N < 0$ is flagged as economically destructive.
2. **Scripted Deterministic Baseline (`StewardCastle`):** Hand-written classical heuristic controller operating identically at every $N \in \{1, 3, 5, 10, 20\}$, establishing the non-LLM engineering reference curve and exact parity anchor.
3. **Human/Rule-Mod Sanity Check (Unit-Verified):** Zero-residual accounting invariant assertions run at every tick (`assert abs(residual) < 1e-6`).

---

## 5. Itemized Budget & Compute Ask

**Total Ask:** **`$150,000` direct flexible funding** + **`500M` newly generated evaluation tokens** (Google/Kaggle inference pool) + **Kaggle FDE collaboration** (8-12 weeks part-time integration).

### 5.1 Direct Grant Funding (`$150,000`, 12-Month Milestones)

| Line Item | Cost (USD) | Basis / Deliverable |
| :--- | ---: | :--- |
| Lead Benchmark Engineer & Research Scientist (1.0 FTE eq. split) | $72,000 | Harbor adapter, deterministic verifier hardening, Private-World rule generator, second-skin Industrial Logistics environment |
| Academic / Non-Profit Collaborator Stipends & Red-Teaming | $28,000 | Independent anti-gaming audit, reward-hacking red-team assays, Shapley/epistasis statistical validation |
| Open-Weight Baseline & Verification Compute (CPU/GPU cloud) | $24,000 | Containerized CI runs, `fast_sim` Act II counterfactual sweeps across 1,000+ archived & new episodes, open-weight baseline evals (`Qwen`, `Llama`, `GLM` families) |
| Documentation, Leaderboard Schema & Dataset Hosting | $12,000 | Public dataset release (Parquet + SQLite ledgers), reproducible analysis notebooks, interactive observatory explorer |
| Institutional Overhead / Indirect (capped, ~10% Sponsorship Track) | $14,000 | Fiscal sponsor administration (university/non-profit indirect rate compliant) |
| **Total Direct Funding** | **$150,000** | **12-month delivery across 4 quarterly milestones** |

### 5.2 Evaluation Inference Token Ask (`500M` Newly Generated Output + Reasoning Tokens)
Estimated directly from empirical OpenERiDU `Helium` / `Sol` effective-work ($W_{\text{eff}}$) budgets (measuring newly generated output + reasoning tokens, separate from cached prompt re-reads):
- **Assumed per-wake generated work:** ~`1.5k`–`3.0k` tokens/wake (mean `~2.2k` tokens/wake across planning + E-10 synthesis).
- **Track A (`openeridu-short`, 60d, `N=1,3,5`):** `~1.0M–1.8M` generated tokens per full `(N=1,3,5)` seed triple; across **15 frontier/open models × 5 private seeds** = **`~120M` tokens**.
- **Track B (`openeridu-full`, 100d, `N=1,3,5,10`):** `~4.5M–6.5M` generated tokens per full `(N=1,3,5,10)` seed bank; across **10 flagship models × 4 private seeds** = **`~240M` tokens**.
- **Second-Skin Transfer Assay (Industrial Supply-Chain / Logistics, `N=1,3,5`, 60d):** **10 models × 3 seeds** = **`~60M` tokens**.
- **Red-Team, Contamination Probes & Re-Runs (16% buffer):** **`~80M` tokens**.
- **Total Generated Token Ask:** **`500M` tokens** (excluding cached prompt reads, which benefit from standard prefix caching).

### 5.3 Kaggle Forward-Deployed Engineer (FDE) Collaboration
- Container hardening (network isolation, deterministic seed injection, read-only rule-table mounting).
- Integration of `openeridu-task/` into Kaggle's managed Harbor evaluation runner and continuous leaderboard pipeline.
- Automated anti-contamination seasonal rotation workflow (`v1-spring`, `v1-summer`, ...).

---

## 6. Deliverables & Milestone Timeline

- **Month 1-2:** Harbor adapter (`openeridu-task/`) + automated unit verifier + `passive_null` and `StewardCastle` baselines live on Kaggle staging.
- **Month 3-4:** `openeridu-short` public leaderboard launch with 8-10 frontier & open-weight baselines.
- **Month 5-8:** Private-World randomized rule generator (`T ~ U[70, 130]`) + `openeridu-full` Act II counterfactual fork runner live with Kaggle FDEs.
- **Month 9-12:** Second-skin **Industrial Supply-Chain / Logistics** isomorphic release + NeurIPS/ICLR Datasets & Benchmarks submission + open Parquet/SQLite dataset archive.
