# OpenERiDU Scientific Release: Executive Synthesis & Publication Package

**Date:** 2026-12-23
**Coordinator:** Autonomous Research Lab Coordinator (Neon)
**Research Team:** 5 Parallel `Gemini Helium (Medium)` Researchers (`Ledger`, `Clockwork`, `Census`, `Switchboard`, `Compass`)
**Workspace Root:** `C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\`
**Integrity Guarantees:** Strictly read-only on `eridu/`, `runs/`, `docs/eridu-v11-corpus.json`, and `docs/v11.2/`; **$0 paid LLM inference spend**; all 6 publication figures visually verified via `read_file`.

---

## 1. Executive Summary: What Survived, What Changed, and What Was Falsified

This sprint audited the entire `280`-directory OpenERiDU corpus (`264` complete 100-day frontier runs across `12` model variants and `4` labs + `40` paired exact-BF16 Stage B compact-model runs) under a single frozen manifest (`manifest.json`) and unified mathematical dictionary (`endpoint_dictionary.md`). Every hypothesis was subjected to an explicit offline falsification gate.

The result is a **significantly stronger, reviewer-proof NeurIPS/ICLR Datasets & Benchmarks scientific release**. Four overstated or confounded claims from the Dec 19 paper draft were transparently falsified or demoted, while six deeper, causally verified discoveries emerged:

### Core Findings That SURVIVED (or Were Sharpened)
1. **The Deadline Constant & Counterfactual Institutional Persistence (`H3 FALSIFIED`, `H4 SURVIVED`, `C4 SURVIVED`):**
   - Across `28,072` saved Day-100 policies (`264` runs), `51` runs embed `545` static `day < 90..101` cutoffs while `2,675` policies use `days_left`. Because `eridu/extend.py` changes `days = 100 -> 400`, it silently reopens `days_left` guards while keeping `day < 99` shut forever.
   - **H3 (`FALSIFIED`):** Under true-horizon replay (`days_left = 0`), **`0 / 12`** historical accelerating cities still accelerate (`max accel_ratio = 1.252`).
   - **H4 (`SURVIVED`):** **`12 / 12`** accelerating cities shift Day-400 wealth by `>10%` (`-70.4%` to `-97.2%`; `neon-solo-01-b` `+1,065%`), while neutralizing `day < 99` in `opus56-castle-solo-01-a` flips it from `0` Act II buildings (`0.024%` `IVA_gain`) to `+94,015` new buildings (`36.24x` before timeout).
   - **Exact `2^5 = 32` Coalition Shapley & `2x2` Mechanism Factorial (`opus56-castle-n5-01`):** Exact Shapley decomposition (`sum(phi) = +150,542,286`) shows **Agents 4 (`+99.16M`, `65.87%`) and 2 (`+49.28M`, `32.74%`) generate `98.61%`** of net institutional value. The `2x2` factorial (`Intact 194.86M`, `days_left=0 57.69M`, `No extra GH actions 45.57M`, `Both 45.36M`, `Full deletion 44.32M`) proves a **`+136.96M` super-additive interaction** between expandable Guild-Hall action capacity and relative-horizon coding.
   - **3-Way Accounting Decomposition (`52/52` exact `dS = dB + dC + dI` identity; `31/31` bit-exact cache match):** Exposes **Asset Liquidation / Operation** vs **Capital Expansion**. Across `26/26` `Gemini Helium` runs, Act II adds **`0` buildings**, yet yields `56.8%-70.5%` ex-inventory `IVA` purely by liquidating inventory into coin, occasionally destroying total wealth (`helium-castle-n10-01`: `-104k / -7.4%` total vs `+572k` ex-inv).
2. **Horizon Crossover & Scale-Invariant Growth-Rate Retention (`H1 REVISED`, `H2 SURVIVED`, `C3 SURVIVED`):**
   - **H1 (`REVISED`):** Raw `S(N=10, D40)` exceeds `1.0` for `Sol` (`1.592`), `Helium` (`1.353`), and `Hydrogen` (`1.114`) while `StewardCastle` bot moves opposite (`0.96 -> 1.07`). Under wake normalization, `Sol` drops to `0.945`, whereas under output-token normalization `Sol` stays `1.924`; **only `Gemini Helium` beats `1.0` on BOTH wake (`1.125`) and token (`1.381`) normalization at Day 40**.
   - **H2 (`SURVIVED`):** Pooled `N in {3,5,10}` daily growth-rate retention (`r_team / r_solo`, Days 50-100) collapses heavy-tailed linear ratios into a clean model-family trait (`beta_logN = -0.00439, t = -8.41`): **`Opus 5.5` (`14k` solo) and `Opus 5.6` (`4.02M` solo, `288x` richer) share nearly identical retention (`0.64 [0.52, 0.78]` vs `0.61 [0.51, 0.70]`)**, compared to `Astra 6.2 (0.65)`, `Neon (0.81)`, `Sol (0.85)`, `Helium (0.91)`, and `Hydrogen (0.93)`.
   - **C3 (`SURVIVED`):** Disjoint split-solo-bank testing (`2,000` splits) confirms capability-retention decoupling is not a denominator artifact (`raw r = -0.4957` vs `split-bank r = -0.4647 [-0.491, -0.412]`).
   - **Dual Collapse Mechanism & `H5` (`FALSIFIED` as standalone graft):** `Astra 6.2` collapses via Phase-1 Guild-Hall ignition lag (`+10.4` to `+18.9d`), whereas `Opus 5.6` has zero ignition lag (`t_GH1 = 22-24` vs `24` solo) and collapses via Phase-2 compounding-rate fragmentation (`4,606` vs `8.8` GH/ag; `log1p(GH@60/ag)` predicts D60-100 growth at `t = +13.86` vs `V@60` `t = +1.13`; `0 / 262` AST `budget_hit` events). However, the `5x5` causal transplant matrix **falsified `H5`** (`GH-build-only`: `0/5 >= 1.10x`, `dynamic_expand_loop`: `2/5 >= 1.10x`, placebo `0` drift), proving Guild Halls are a **necessary capacity multiplier**, not a standalone sufficient graft.
3. **Spontaneous Code-Reuse Wall & Rationality of Non-Adoption (`H9 REVISED/FALSIFIED`):**
   - Across `18` true unguided multi-agent runs (`110` published entries, `3,485` prompt-verified exposed wakes), voluntary foreign imports are **`0 / 3,485` (`0.000%`)** with **`0` inspections** (vs `70 / 164` in the `2` guided runs `neon-gen1-n10-s101` and `neon-gen2-n10-s101`).
   - **H9 Graft Value (`n = 26` unguided rules):** Grafting published peer rules unadapted into non-importing seats yields **`0 / 26` (`0%`) positive (`>+1%`)**, **`10 / 26` (`38.5%`) neutral**, and **`16 / 26` (`61.5%`) negative (`<-1%`, median `-1.69%`)**. Blind peer-code adoption destroys value; the real gap is that agents neither inspect (`0`) nor adapt peer code.
4. **Stage B (`SmolSwarm-9B` vs `Qwen3.5-9B`, `n = 40`): Passive-Baseline Failure Survives Accounting Fix (`C-15 SURVIVED`, `C-16 FALSIFIED`):**
   - `SmolSwarm-9B` cuts output tokens to `0.573x` (`p = 0.00195`), E-10 rejections to `0.378x` (`p = 0.00195`), and raises `Score / 1k Out` to `1.686x` (`10/10` seed wins).
   - Adding back starting inventory (`I_0 = 86 / seat`) reduces negative non-inventory outcomes from **`38 / 40` (`X_100`) to `8 / 40` (`Delta K_100`)** and turns the `N=4` efficiency contrast null (`-0.905, p=0.0117` -> `+0.225, p=0.4395`).
   - **Crucially, the Passive-Baseline Failure survives completely:** **`36 / 40`** runs underperform issuing empty replies (`606` solo / `2,424` `N=4` at D100; `35 / 40` at D400).
5. **Honest Negative Controls Preserved (`H6 FALSIFIED`, `C7 FALSIFIED`, `C8 REVISED`):**
   - **Multilayer Hub Divergence (`H6 FALSIFIED`):** Across `69` `N in {10,20}` runs (`237` all-4-active days), observed `#1 Talk != #1 AutoTrade` is **`85.0%`**, strictly **below** the tie-aware permutation null **`92.7%` `[89.8%, 95.5%]` (`p = 1.000`)**. Cumulative 100-day disattenuated `Talk-AT` median `rho = +0.213` (not orthogonal `0.03`). **Temporal institutionalization SURVIVED** (`Talk` falls `55% -> 6%`, `Policy Web` rises `28% -> 58%`, `AutoTrade` rises `17% -> 39%`).
   - **Centrality vs. Causal Influence (`C7 FALSIFIED`):** Reconciled against Clockwork's exact causal deltas (`4` cities, `35` seats), no network layer consistently predicts seat-program Shapley/LOO value (`AT rho`: `0.00, -0.59, +0.10, -0.16`; on `opus56-n5`, simple `D100 wealth` `+0.90` beats every graph layer).
   - **External Validation of Frozen `s7` Predictor (`C8 REVISED`):** Shrinks from `0.979` LOMO to `0.8548` external ROC-AUC (`0%` recall at `p>=0.5`), beaten by single feature `guild_hall_staffed_per_agent` (`0.9194`).

---

## 2. Revised Title, Abstract & 9-Page NeurIPS/ICLR D&B Paper Outline

### Recommended Title
> **When the Minds Go Quiet: Horizon-Dependent Collective Scaling and Counterfactual Institutional Persistence in Multi-Agent LLM Economies**

### Revised Abstract (Publication-Ready)
Multi-agent LLM deployments are typically evaluated by what teams produce while models are actively queried, leaving open whether collective gains persist across horizons or survive after inference stops. We introduce **OpenERiDU**, a deterministic, zero-residual multi-agent economic benchmark and `264`-run frontier corpus (`12` model variants across `4` laboratories, plus `40` paired exact-BF16 compact-model runs) where agents trade, build compounding infrastructure, voluntarily `sleep`, and compile sandboxed executable policies (`E-10`) that continue running for `300` days after all LLM inference terminates (Act II). By cloning exact Day-100 states and replaying deterministic counterfactuals (`0` inference cost), we separate physical capital from software persistence and establish four empirical findings. First, collective scaling is horizon-dependent: teams can match or beat solo parity during early bootstrapping (Day 40), yet lose late compounding via two distinct mechanisms (ignition lag in `GPT-6.2 Astra` vs. compounding-rate fragmentation in `Claude Opus 5.6`), while scale-invariant daily growth-rate retention (`r_team / r_solo`, Days 50-100) emerges as a stable model-family trait (`Opus 5.5` at `14k` solo and `Opus 5.6` at `4.02M` solo share `0.64` vs. `0.61` retention). Second, Act II counterfactuals expose a **Deadline Constant**: `0 / 12` historically accelerating cities continue accelerating when `days_left` is held at zero (`H3`), whereas neutralizing static `day < 99` guards unlocks `+94,015` buildings in an otherwise dormant solo city (`0.024%` intact `IVA`). Exact `2^5` coalition Shapley analysis on `Opus 5.6 N=5` (`+150.54M` software value) reveals `98.61%` concentration in two seats and a `+136.96M` interaction between Guild-Hall action capacity and relative-horizon guards, while 3-way accounting decomposition exposes an inventory-liquidation mirage across `26/26` `Gemini Helium` runs (`0` Act II buildings, `98.4%` awake). Third, unguided swarms exhibit `0 / 3,485` (`0.000%`) voluntary foreign code imports, yet grafting `26` published peer rules unadapted destroys wealth in `61.5%` of cases (`H9`), and tie-aware permutation nulls falsify prior claims of above-chance multilayer hub divergence (`85.0%` observed vs. `92.7%` null) while confirming temporal institutionalization (`Talk 55% -> 6%`, `Policy Web 28% -> 58%`). Fourth, in a paired `40`-run compact-model transfer study, self-distilled `SmolSwarm-9B` cuts output tokens `-42.7%` (`p = 0.00195`), yet `36 / 40` compact runs underperform issuing empty replies. We release the frozen engine, `304` audited trajectories, counterfactual replay suite, and Harbor-ready evaluation specification.

### 9-Page NeurIPS/ICLR Datasets & Benchmarks Outline
- **§1 Introduction (1.0p):** The post-inference evaluation gap; summary of 4 falsification-hardened contributions; **Figure 1** (Protocol & 4-Branch Counterfactual Architecture).
- **§2 The OpenERiDU Environment & Corpus (1.2p):** Zero-residual closed economy, `3` shared + `2` policy actions, Guild Halls, voluntary `sleep`, E-10 AST library, canonical `264 + 40` corpus (`manifest.json`), mandatory passive & `StewardCastle` controls.
- **§3 Horizon-Dependent Collective Scaling & Growth Retention (1.5p):** Horizon crossover `S(N, t)` (raw + wake/token normalized `H1`), scale-invariant `r_team / r_solo` (`H2`), split-solo-bank validation (`C3`), Labor-vs-Capital `W_eff` efficiency; **Figure 2**.
- **§4 Mechanisms of Collapse & Counterfactual Institutional Persistence (2.0p):** Dual collapse diagnosis (`Astra 6.2` ignition lag vs `Opus 5.6` Phase-2 drop), `2^5` Shapley + `2x2` GH x Horizon interaction (`+136.96M`), `5x5` guild-hall graft negative result (`H5`), **The Deadline Constant** (`H3/H4`), 3-way `(dB, dC, dI)` Liquidation Mirage (`Helium 26/26`), external validation shrinkage of `s7` predictor (`C8`); **Figures 3 & 4**.
- **§5 Reuse Failure, Network Nulls & Compact-Model Transfer (1.8p):** `0 / 3,485` voluntary reuse + `H9` `61.5%` negative unadapted graft; honest negative control on multilayer hub divergence (`H6`: `85.0%` vs `92.7%` null) & centrality-vs-Shapley (`C7`) alongside surviving temporal institutionalization; Stage B `40`-run transfer (`-42.7%` tokens vs `36/40` passive failure + `Delta K_t` fix); **Figures 5 & 6**.
- **§6 Related Work, Limitations & Private-World Roadmap (1.5p):** Explicit **SwarmWorld** & **RELIC** boundary matrix (4 concessions, 6 unique contributions), verified precedents (`compass/verified_additions.bib`), explicit limitations (`Opus 5.6` Seed-1 `n=1`, `2`-world frontier variance, CLI harness coupling, `sol-policyonly` `n=1` pilot), and Harbor / randomized-horizon private-world protocol.

---

## 3. Visual QA Sign-Off (All 6 Publication Figures Verified via `read_file`)

| Figure | File Path | Content Verified | Visual QA Verdict |
| :--- | :--- | :--- | :--- |
| **Fig 1** | `figures/fig1.png` (+ `.pdf`) | Act I -> Day-100 Clone -> Act II 4-branch counterfactual protocol & mandatory controls | **PASS** (zero overlap, zero clipping, crisp hierarchy) |
| **Fig 2** | `figures/fig2.png` (+ `.pdf`) | Horizon crossover `S(10, t)` vs Bot, H1 D40 wake/token strip, H2 `r_team/r_solo` forest plot with raw dots | **PASS** (clean end labels, aligned solo V100 column) |
| **Fig 3** | `figures/fig3.png` (+ `.pdf`) | Guild-Hall gap trajectories, `Opus 5.6 N=5` `2x2` factorial (`+137.0M`) + exact `2^5` Shapley (`98.6%`), `5x5` transplant (`H5 FALSIFIED`) | **PASS** (crisp 3-panel layout, zero collisions) |
| **Fig 4** | `figures/fig4.png` (+ `.pdf`) | Deadline Constant paired slopegraph (`shipped` vs `true_horizon` + `opus56-solo` guard-off jump) & 3-way `(dB, dC, dI)` mirage | **PASS** (legible callouts, clean diverging bars) |
| **Fig 5** | `figures/fig5.png` (+ `.pdf`) | `0/3,485` code-reuse wall + `H9` graft distribution (`62%` neg); `H6` hub null (`85.0%` vs `92.7%`) + temporal institutionalization | **PASS** (honest negative control clearly framed) |
| **Fig 6** | `figures/fig6.png` (+ `.pdf`) | Stage B `1.686x` efficiency vs `2,424` passive floor (`36/40` fail); `X_t -> Delta K_t` fix (`38/40 -> 8/40`); Frontier `W_eff` Pareto | **PASS** (raw dots behind summaries, zero clutter) |

---

## 4. Bibliography Verification Summary

Full audit in `compass/bib_audit.csv` and ready-to-merge BibTeX in `compass/verified_additions.bib`:
- Audited `43` entries in `docs/paper/references.bib`: `37` `VERIFIED_PRIMARY`, **`2` `REVISED_FIX`** (`MOSAIC` fixed to NeurIPS 2026 He et al. *Multi-Scale Adaptive Inference Control*; `MPT` demoted to verified `arXiv:2610.22322` Oct 2026 preprint), and **`4` `UNVERIFIED_DROP`** (`openai2026jagged`, `metr2026q4`, `hall2026political_economy`, `brynjolfsson2026hayek`).
- Added **`21` `VERIFIED_PRIMARY`** classical & 2025-2026 precedents (`SwarmWorld`, `Factorio LE`, `CoffeeBench`, `CooperBench`, `2612.31265`, `Schaeffer 2304.15004`, `2604.02460`, `Kim et al. 2512.08296`, `COMA`, `Difference Rewards`, `AI Economist`, `Melting Pot 2.0`, `GovSim`, `MAST`, `Voyager`, `Brooks`, `Conway`, `North`, `Ostrom`, `Woolley 2010`, `Kivela 2014`, `DeepMind AGI Cognitive Framework 2605.28405`).

---

## 5. Prioritized Remaining Open Experiments (Requires Future Paid Compute / Kaggle Fund)

In strict priority order when inference budget is approved:
1. **Complete `opus56-castle-n20-01` (Days 64 -> 100)** + **4 additional `Opus 5.6` Seed-1 solos** + **Seed-2 `Opus 5.6` (`N=1, 5, 10`)** so `Opus 5.6` matches `v11.2` replication power.
2. **`GPT-6.3 Astra` standard (`castle`) runs at `N = 1, 5, 10`** (currently only `contrib` `N=1, 10` exist) to cleanly isolate generational retention gain (`0.65 -> 0.88`).
3. **Single-Model Dual-Harness Control (`N = 1, 5`)** running one model through two CLI/API harnesses to bound harness-prompt confounds prior to unified Kaggle API proxy deployment.
4. **Multi-Seed `policyonly` (`E2`) & Adaptive Peer-Code Adaptation Study:** Replace the `n=1` `sol-policyonly-n5-01` pilot with a `5`-seed paired chat-ablation, and test whether prompting agents to *inspect and parameterize* peer library rules overcomes the `61.5%` blind-graft penalty (`H9`).
5. **10-World Confirmatory Grid on Private Randomized Horizons (`T ~ U[70, 130]`) + Supply-Chain Second Skin** (the core milestone of the `$150k` Kaggle Benchmark Fund proposal).
