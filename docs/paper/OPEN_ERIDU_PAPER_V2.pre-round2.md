---
title: "When the Minds Go Quiet: Horizon-Dependent Collective Scaling and Counterfactual Institutional Persistence in Multi-Agent LLM Economies"
author: "Open ERiDU Contributors"
bibliography: references_v2.bib
---

# When the Minds Go Quiet: Horizon-Dependent Collective Scaling and Counterfactual Institutional Persistence in Multi-Agent LLM Economies

**Authors:** Open ERiDU Contributors

**Target track:** NeurIPS / ICLR Datasets and Benchmarks

**Evidence base:** Scientific Release of December 23, 2026 (`research-runs/eridu-scientific-release/`). Claim identifiers (`C-01` to `C-20`) refer to `claims_ledger.csv`; hypothesis identifiers (`H1` to `H9`) refer to its falsification gates.

---

## Abstract

Multi-agent language-model systems are usually scored while their models are being queried. That leaves two questions open: whether collective gains hold as the horizon lengthens, and whether anything a team builds keeps working once inference stops. We introduce **OpenERiDU**, a deterministic multi-agent economy with exact integer accounting, and **Headcount Bench**, the evaluation protocol built on it. Agents trade, build compounding infrastructure, sleep voluntarily, and write sandboxed executable policies. After Day 100 all inference ends and the saved policies run alone for 300 days. We release 304 complete 100-day trajectories: 264 frontier runs (12 model variants, 4 laboratories) and 40 paired compact-model runs. Cloning Day-100 states and replaying them deterministically separates physical capital from saved software at zero inference cost.

Four findings survive explicit falsification gates. (1) Scaling is horizon-dependent. Three model families exceed solo parity at Day 40 with ten agents, and none does at Day 100 under standard framing. Daily growth-rate retention is a more stable summary: two Claude generations whose solo wealth differs by 288x retain 0.64 and 0.61 of solo growth. (2) Post-inference growth depends on how programs encode time. None of 12 historically accelerating cities accelerates when the announced horizon is preserved. In one five-agent city, saved software adds 150.54M in wealth, two seats hold 98.61% of the exact Shapley value, and 136.96M is an interaction between action capacity and horizon semantics. (3) Unguided agents import peer code in 0 of 3,485 exposed wakes, yet grafting 26 published rules without adaptation lowers wealth in 61.5% of cases and never raises it by more than 1%. (4) A self-distilled 9B model cuts output tokens by 42.7%, yet 36 of 40 compact-model runs score below an agent that never replies. We also report the hypotheses that failed, including our own earlier claim about communication hubs.

---

## 1. Introduction

Teams of language-model agents are now evaluated on software, research, and simulated markets [@khatua2026cooperbench; @zhou2026autoresearch; @sugiura2026coffeebench]. Most of these evaluations end when the models stop being called. A deployed team, however, leaves things behind: schedules, scripts, automation rules, and standing orders. Whether those artifacts keep producing value, or quietly stop, is part of what the team accomplished. We call the missing measurement the **post-inference evaluation gap**.

Closing it requires controls that are hard to obtain in open-ended environments. Three confounds matter most.

1. **Horizon.** A ratio of team output to solo output depends on when it is read. In a compounding economy, small differences in growth rate become large differences in final wealth, so a single end-point ratio mixes early coordination gains with late compounding losses.
2. **Attribution.** If wealth rises after inference stops, the cause may be capital that already existed rather than software the agents wrote. Separating the two requires replaying the same state with the software removed.
3. **Accounting.** Wealth can rise because assets were created or because inventory was sold. A total score does not distinguish them, and a score without a do-nothing baseline can hide agents that make things worse.

OpenERiDU is built to control all three. It is a closed economy with integer accounting and a deterministic engine, so any Day-100 state can be cloned and replayed under altered conditions without further inference. Headcount Bench is the protocol on top: matched solo baselines, a passive empty-reply floor, a scripted bot, a two-act design, and a five-number profile in place of a single score.

**Contributions.**

1. **An environment and corpus (Section 2).** A deterministic economy with executable agent-written policies, and 264 frontier plus 40 compact-model trajectories under a frozen manifest and endpoint dictionary.
2. **Horizon-indexed scaling (Section 3).** Parity curves $S(N,t)$ with wake and token normalization, and a growth-rate retention statistic that is unchanged by multiplicative rescaling of wealth.
3. **Counterfactual institutional persistence (Section 4).** Exact program deletion, exact $2^5$ seat Shapley values, a capacity-by-horizon factorial, rule transplants, and a three-way accounting split. These isolate what we call the **Deadline Constant**: programs that behave identically during the active phase diverge after it, depending on whether they encode the deadline as a fixed day or as days remaining.
4. **Reuse, network, and compact-model audits with negative results reported (Section 5).** We retain an empirical code-reuse wall, report that naive reuse would not have helped, and withdraw two claims about communication networks.

We do not claim to be the first to observe coordination loss, executable agent institutions, or stigmergic reuse. Section 6 states these concessions explicitly.

---

## 2. Environment, Zero-Residual Accounting, and the 304-Trajectory Corpus

### 2.1 The economy

A settlement has $N \in \{1,2,3,5,10,20\}$ symmetric seats that share one objective: total settlement wealth at the end of the active phase, net of starting wealth. Raw goods (grain, flax, timber, clay) are processed into bread, cloth, bricks, furniture, and later wine. Houses consume goods and yield workers and taxes. Every seat begins with the same small endowment, including inventory worth $I_0 = 86$ at reference prices.

Each seat has three shared daily actions and two policy-only actions (all 264 frontier runs use this setting). A staffed **Guild Hall** adds policy-only actions, so Guild Halls raise the rate at which saved programs can build. They are the main route to compounding growth.

**Accounting.** Wealth is the sum of building book value, net coin (coin plus escrow minus debt), and inventory at fixed reference prices:

$$W_t = B_t + C_t + I_t .$$

Construction is booked at reference cost and is therefore score-neutral when it occurs. All quantities are integers. Score recomputation agrees with the engine journal on 264 of 264 frontier runs with zero mismatches (`C-01`).

### 2.2 Bounded observation, voluntary sleep, and executable policies

A waking agent receives a size-capped observation. In the `v11.2-frozen` cohort, mean roster visibility is 100% up to $N=5$, 66.2% at $N=10$, and 30.2% at $N=20$, so larger teams coordinate with partial information.

Agents can write policies in **E-10**, a small typed language with triggers, bounded loops, and a daily budget on evaluated syntax-tree nodes. Policies run every day, including days on which their author is asleep. Sleep is voluntary and costs no inference. This creates a real trade-off between labor (staying awake to act) and capital (writing rules and sleeping). Once a settlement reaches a sufficient level, agents may publish policies to a shared library and import those of peers.

No frontier run hit the evaluation budget (0 of 262 audited), so the scaling results below are not caused by compute-limit refusals.

### 2.3 Two acts and five replay conditions

**Act I** (Days 1 to 100) uses live inference. **Act II** (Days 101 to 400) uses none. We clone the Day-100 state and continue it under one of five conditions:

- `shipped_d400`: the engine's standard extension, which resets the horizon variable from 100 to 400 days.
- `true_horizon`: `days_left` is held at 0, preserving the horizon that agents were told.
- `rolling_30d`: `days_left` is held at 30.
- `guard_neutralized`: static comparisons of the form `day < 99` are replaced by true.
- `program_deleted`: all policies, signals, and pending edits are cleared, while buildings, workers, coin, debt, stock, listings, and escrow are kept.

Program-added wealth is $\Delta S_{\text{prog}} = S_{400}^{\text{intact}} - S_{400}^{\text{deleted}}$. Our primary share is

$$\text{IVA}_{\text{gain}} = \frac{S_{400}^{\text{intact}} - S_{400}^{\text{deleted}}}{S_{400}^{\text{intact}} - S_{100}},$$

and every $\Delta S_{\text{prog}}$ is reported with its exact split $\Delta S_{\text{prog}} = \Delta B + \Delta C + \Delta I$. Our Act II replays match 31 of 31 cached intact results and 31 of 31 cached deleted results to the integer, and the split holds exactly in 52 of 52 audited pairs. Three of those pairs reached a wall-clock limit before Day 400 because the cities had grown very large; we exclude them from Day-400 end-point claims.

![Figure 1](../../research-runs/eridu-scientific-release/figures/fig1.png)

**Figure 1. Protocol.** Act I runs live inference for 100 days with three shared and two policy-only actions per seat, a bounded observation window, and four logged interaction layers. The Day-100 state is then cloned and continued without inference. The diagram shows four of the five replay conditions; `rolling_30d` is described in the text. Controls appear along the bottom: the passive empty-reply floor (606 at $N=1$ and 2,424 at $N=4$ on Day 100), the scripted StewardCastle bot, the accounting audit, and cohort isolation.

### 2.4 Corpus

The repository contains 280 top-level run directories. Of these, 264 are complete 100-day frontier runs, 4 are short smoke tests, 5 are incomplete or paused, and 7 are not runs. The 264 comprise 167 runs under the standard prompt, 94 under a cooperative-contribution prompt (`contrib`), and 3 with special prompts, identified by the hash of the system prompt. Runs come from 12 requested model variants and 4 laboratories (Table 1). The 40 compact-model runs (Stage B) form a separate paired design and are never pooled with the frontier corpus.

**Table 1. Complete 100-day frontier runs by model.** Special prompts: two Gemini 4 Neon runs with explicit library-reuse guidance and one GPT-6.2 Sol run without free-text chat.

| Model | Laboratory | Standard | Contrib | Special | Total |
|:--|:--|--:|--:|--:|--:|
| GPT-6.3 Astra | OpenAI | 0 | 2 | 0 | 2 |
| GPT-6.2 Astra | OpenAI | 20 | 2 | 0 | 22 |
| GPT-6.2 Sol | OpenAI | 22 | 0 | 1 | 23 |
| GPT-6.1 Terra | OpenAI | 8 | 0 | 0 | 8 |
| Claude Opus 5.6 | Anthropic | 5 | 0 | 0 | 5 |
| Claude Opus 5.5 | Anthropic | 20 | 30 | 0 | 50 |
| Claude Fable 5.2 | Anthropic | 7 | 7 | 0 | 14 |
| Gemini Helium | Google DeepMind | 13 | 13 | 0 | 26 |
| Gemini 4 Neon | Google DeepMind | 22 | 20 | 2 | 44 |
| Gemini 4 Hydrogen | Google DeepMind | 36 | 20 | 0 | 56 |
| Inkling 2 Small | Thinking Machines | 6 | 0 | 0 | 6 |
| Inkling 2 Mini | Thinking Machines | 8 | 0 | 0 | 8 |
| **Total** | **4 laboratories** | **167** | **94** | **3** | **264** |

### 2.5 Controls and statistical protocol

**Passive floor.** Agents that return empty replies score 606 at $N=1$ and 2,424 at $N=4$ on Day 100, and 2,412 and 9,648 on Day 400. Agency value is $\text{AV}_N(t) = V_N^{\text{agent}}(t) - V_N^{\text{passive}}(t)$. A negative value means the agents did worse than doing nothing.

**Scripted bot.** StewardCastle, a deterministic heuristic, attains Day-100 parity between 1.048 and 1.069 for $N \in \{2,3,5,10,20\}$. The environment therefore does not mechanically prevent teams from reaching solo parity.

**Effective work.** Following @zhou2026autoresearch, we count newly generated output and reasoning tokens ($W_{\text{eff}}$) and keep cached prompt reads separate. We count committed wakes, not accepted attempts; the two differ in 54 of 264 runs.

**Uncertainty.** Bootstraps resample runs within world seed and never treat days or seats as independent. Matched-seed contrasts in Stage B use exact sign-flip tests. The frontier corpus was inspected before several of these analyses were designed, so frontier results are descriptive; "survived" means that a claim passed a stated gate on this corpus, not that it was preregistered. Cohorts with one seed (Claude Opus 5.6 and GPT-6.3 Astra) are marked wherever they appear.

---

## 3. Horizon-Dependent Collective Scaling

### 3.1 Parity depends on when it is measured (H1, revised)

For matched seeds, let $\overline{V}_{N,s}(t)$ be mean score over replicates. Parity is

$$S(N,t) = \frac{\sum_{s} \overline{V}_{N,s}(t)}{N \sum_{s} \overline{V}_{1,s}(t)} .$$

At Day 40, ten-agent teams exceed parity under standard framing for GPT-6.2 Sol (1.592), Gemini Helium (1.353), and Gemini 4 Hydrogen (1.114). By Day 100 all three are below it (Table 2). The scripted bot moves the other way, from 0.96 to 1.07, so the decline is not a property of the environment.

Part of the early advantage is extra effort. Per committed wake, Sol falls to 0.945 and Hydrogen to 0.585, because their teams wake 1.72 and 1.67 times as often per agent as their solos. Per output token, Sol rises to 1.924. Among cells whose raw Day-40 parity exceeds 1.0, only Gemini Helium also exceeds 1.0 under both normalizations (1.125 per wake and 1.381 per token under standard framing).

The late decline is common but not universal. Under `contrib` framing, Hydrogen remains above parity at Day 100 (1.427), although its per-wake ratio is 0.589.

**Table 2. Parity at $N=10$.** Brackets are 95% solo-conditional bootstrap intervals, which resample solo runs and exclude team-side variance. A dagger marks a single-seed cohort with one team run and one solo run, for which no interval is available.

| Model (framing) | $S$ at Day 40 | Per wake, Day 40 | Per token, Day 40 | $S$ at Day 60 | $S$ at Day 100 |
|:--|:--|--:|--:|--:|:--|
| GPT-6.2 Sol (standard) | 1.592 [1.163, 2.278] | 0.945 | 1.924 | 1.481 | 0.986 [0.714, 1.492] |
| Gemini Helium (standard) | 1.353 [1.236, 1.496] | 1.125 | 1.381 | 1.198 | 0.803 [0.779, 0.828] |
| Gemini Helium (contrib) | 1.183 [0.975, 1.504] | 1.124 | 1.134 | 1.052 | 0.932 [0.674, 1.512] |
| Gemini 4 Hydrogen (standard) | 1.114 [0.957, 1.323] | 0.585 | 1.001 | 0.907 | 0.922 [0.770, 1.117] |
| Gemini 4 Hydrogen (contrib) | 1.345 [1.142, 1.572] | 0.508 | 0.797 | 1.291 | 1.427 [1.145, 1.899] |
| Gemini 4 Neon (standard) | 0.947 [0.801, 1.147] | 0.589 | 0.844 | 0.755 | 0.408 [0.291, 0.660] |
| GPT-6.2 Astra (standard) | 0.561 [0.491, 0.661] | 0.295 | 0.594 | 0.371 | 0.068 [0.049, 0.111] |
| Claude Opus 5.5 (standard) | 0.298 [0.243, 0.400] | 0.524 | 1.222 | 0.188 | 0.109 [0.077, 0.175] |
| Claude Opus 5.6 (standard)$^\dagger$ | 0.599 | 0.683 | 1.407 | 0.308 | 0.036 |

![Figure 2](../../research-runs/eridu-scientific-release/figures/fig2.png)

**Figure 2. Horizon dependence and growth retention.** Left: ten-agent parity $S(10,t)$ by day under standard framing; the grey dashed line is the scripted bot. Middle: Day-40 parity in raw form (circles), per wake (squares), and per output token (triangles). Right: growth-rate retention pooled over $N \in \{3,5,10\}$ with 95% bootstrap intervals; faint dots are runs, brackets give solo and team run counts, and the right column gives mean solo wealth at Day 100. Claude Opus 5.6 uses one seed.

### 3.2 Growth-rate retention separates models more cleanly than wealth ratios (H2)

End-point ratios exaggerate small differences in compounding, a known hazard of nonlinear metrics [@schaeffer2023mirage]. We therefore compare growth rates. With $r_i = \frac{1}{50}\ln\left(V_i(100)/V_i(50)\right)$, retention is $\rho_r = \overline{r}_{\text{team}} / \overline{r}_{\text{solo}}$, pooled over $N \in \{3,5,10\}$. The statistic is scale-invariant in one precise sense: multiplying a model's wealth by a constant leaves it unchanged. It is not invariant to team size. A regression with model-by-framing effects gives $\beta_{\log N} = -0.00439$ ($t = -8.41$, $n = 233$), so growth falls as teams get larger.

**Table 3. Growth-rate retention over Days 50 to 100, standard framing unless noted.** The dagger marks a single-seed cohort whose interval reflects team runs only.

| Model | Mean solo score, Day 100 | Solo growth per day | $\rho_r$ [95% CI] | Solo / team runs |
|:--|--:|--:|:--|--:|
| Claude Opus 5.6$^\dagger$ | 4.02M | 10.11% | 0.61 [0.51, 0.70] | 1 / 3 |
| Claude Opus 5.5 | 14.0k | 2.89% | 0.64 [0.52, 0.78] | 10 / 6 |
| GPT-6.2 Astra | 2.64M | 10.12% | 0.65 [0.55, 0.75] | 10 / 6 |
| Claude Fable 5.2 (contrib) | 54.7k | 4.09% | 0.69 [0.63, 0.73] | 2 / 3 |
| Gemini 4 Neon | 100.0k | 5.46% | 0.81 [0.75, 0.88] | 10 / 9 |
| GPT-6.2 Sol | 79.5k | 5.43% | 0.85 [0.80, 0.90] | 10 / 8 |
| Gemini Helium | 29.8k | 4.50% | 0.91 [0.81, 1.00] | 4 / 6 |
| Gemini 4 Hydrogen | 19.5k | 3.87% | 0.93 [0.87, 1.01] | 10 / 18 |

Retention clusters by model rather than by capability. Claude Opus 5.6 is 288 times richer than Claude Opus 5.5 when working alone, yet the two retain nearly the same share of solo growth (0.61 and 0.64). GPT-6.3 Astra retains 0.88 under `contrib` framing, but with one solo and one team run and a different prompt from the GPT-6.2 Astra estimate, this does not establish a generational gain.

**Denominator check (C3).** Because solo wealth appears in the denominator of $S$, a negative relation between capability and parity could be mechanical. We split each solo bank into disjoint halves, using one for capability and the other for the denominator. Across 10 model-framings the correlation between log solo wealth and log $S(10,100)$ moves only from $-0.496$ to $-0.465$ (2,000 splits, 95% split interval $[-0.491, -0.412]$). Shared-denominator coupling does not explain the relation. The split interval describes the partitioning procedure, not sampling uncertainty over 10 model-framings, so we interpret the correlation as descriptive. Absolute team and solo wealth should always accompany $S$: Helium's Day-100 parity rises from 0.802 to 0.932 between framings mainly because its solo mean falls from 29.8k to 24.4k.

### 3.3 Labor and capital (C-18)

Models with similar parity reach it in different ways. At $N=10$ under standard framing, Gemini Helium is awake on 98.4% of agent-days and GPT-6.2 Sol on 24.9%. Median score per wake is 228.6 for Helium (all four $N=10$ runs) and 3,149.4 for Sol; the single Claude Opus 5.6 run is awake 42.0% of the time and earns 3,445.5 per wake. We describe the first pattern as intelligence used as labor and the second as intelligence used as capital. The labels describe strategy, not skill: the one ten-agent GPT-6.3 Astra run (`contrib`) is awake on 100% of agent-days and earns 35,002 per wake.

The labels do not depend on how unsold goods are valued. Re-scoring all 264 runs with inventory at 0% to 100% of reference price leaves the ranking of model medians nearly unchanged (Spearman at least 0.979; `C-17`).

---

## 4. Collapse Mechanisms and Counterfactual Institutional Persistence

### 4.1 Two routes to late collapse (C-05)

GPT-6.2 Astra and Claude Opus 5.6 both lose most of their solo advantage in teams, but the losses begin at different points.

- **Ignition lag (GPT-6.2 Astra).** Teams of 3, 5, and 10 build their first Guild Hall 18.4, 18.9, and 10.4 days later than solos, whose mean is Day 26.1. At $N=20$ the lag is 0.4 days and retention rises to 0.86.
- **Compounding loss without lag (Claude Opus 5.6, one seed).** Teams build their first Guild Hall on Days 22 to 24, against Day 24 for the solo. They then accumulate far fewer: 8.8 Guild Halls per agent at $N=10$ by Day 100, against 4,606 for the solo. Growth falls from 10.11% to 5.16% per day. These counts measure accumulation, not capacity in use at the close: on Day 100 only 18 workers staff the solo's Guild Halls, against 34.6 per agent in the ten-agent team.

The distinction concerns onset. Astra teams also compound more slowly after ignition (retention 0.65), so lag is an additional loss for Astra rather than the whole explanation.

Across 262 runs, with model-by-framing effects, Guild Halls per agent at Day 60 predict growth over Days 60 to 100 ($t = +13.86$), while wealth per agent at Day 60 does not once Guild Halls are included ($t = +1.13$). This is an association. The next two subsections test it causally.

### 4.2 Exact credit in one accelerating city (C-09)

`opus56-castle-n5-01` ends Act I with 2.20M, less than the 4.02M of the same model working alone on that seed. By Day 400 it reaches 194.86M against 99.02M for the solo. Deleting its programs leaves 44.32M, so saved software adds 150,542,286, or 78.1% of post-inference gain.

**Seat Shapley values.** With five seats we evaluate all $2^5 = 32$ coalitions exactly (Table 4, left). Agents 4 and 2 hold 98.61% of the total and Agent 1 is slightly negative. Agent 1's growth rule stops at a fixed day, whereas the main building rules of Agents 2 and 4 test `days_left`, which the standard extension reopens.

**Capacity by horizon.** A $2 \times 2$ factorial crosses extra Guild Hall actions (kept or zeroed) with horizon semantics (extended or held at zero). Removing either factor removes more than 90% of the software value, and the interaction is 136,962,318.

**Table 4. Exact counterfactuals for `opus56-castle-n5-01`.** Shapley values sum to 150,542,286.

| Seat | Shapley value | Share | | Replay arm | Day-400 score |
|:--|--:|--:|:-:|:--|--:|
| Agent 4 | +99,164,841 | 65.87% | | Intact, extended horizon | 194,862,849 |
| Agent 2 | +49,284,954 | 32.74% | | Intact, `days_left = 0` | 57,693,580 |
| Agent 3 | +2,013,943 | 1.34% | | No extra Guild Hall actions, extended horizon | 45,567,746 |
| Agent 5 | +406,586 | 0.27% | | No extra Guild Hall actions, `days_left = 0` | 45,360,795 |
| Agent 1 | -328,037 | -0.22% | | Programs deleted | 44,320,563 |

Two qualifications apply. First, most of the added wealth is goods rather than capital: $\Delta B = +4.27$M, $\Delta C = +16.43$M, and $\Delta I = +129.83$M, the last valued at fixed reference prices. Second, the result is specific to the extended horizon. If `days_left` is held at 0, the intact city still beats program deletion, but the share of post-inference gain due to software falls from 78.1% to 24.1%.

![Figure 3](../../research-runs/eridu-scientific-release/figures/fig3.png)

**Figure 3. Capacity, credit, and transplants.** A: cumulative Guild Halls per agent over Act I on a log scale; legend values are Day-100 levels. B: Day-400 scores for the five replay arms of `opus56-castle-n5-01` (top) and exact Shapley values for its five seats (bottom). C: Day-400 score relative to the untouched city for four rule transplants into five target cities. The dotted line is the 1.10x gate.

### 4.3 A Guild Hall rule alone does not transfer growth (H5, falsified)

If capacity were sufficient, giving a stagnant city a rule that builds Guild Halls should start compounding. We inserted four rules into each of five five-agent cities at the head of the execution order, and compared each with the untouched city. A placebo rule produced exactly zero drift in 5 of 5 cities. The Guild Hall rule reached the 1.10x gate in 0 of 5 (0.53x to 1.00x). Adding house construction reached it in 1 of 5, and a full expansion loop in 2 of 5 (Claude Opus 5.5 at 1.39x and Gemini 4 Neon at 1.24x). Head-of-order insertion can crowd out host rules, which may account for part of the harm.

Taken with Section 4.2, the evidence supports a limited conclusion: extra action capacity was necessary for most of the software value in the one city where we removed it, and adding it was not sufficient in the cities where we grafted it.

### 4.4 The Deadline Constant (H3 falsified, H4 survived)

During Act I, `day < 99` and `days_left > 1` are the same instruction. After it they are not. The standard extension changes the horizon from 100 to 400 days, which reopens every rule that tests `days_left` and leaves every rule that tests a fixed day closed. Across 28,072 saved policies in 264 runs, 2,675 refer only to `days_left`, and 545 policies in 51 runs contain a fixed cutoff between Day 90 and Day 101.

We replayed 32 runs under four horizon conditions, for 128 branches. Twelve are the cities that earlier analysis had labeled as accelerating.

- **H3.** Acceleration does not survive the original horizon. We define the acceleration ratio as growth over Days 250 to 400 divided by growth over Days 100 to 250, with a gate of 1.3. With `days_left` held at 0, **0 of 12** cities pass, and the largest ratio is 1.252. The gate is stricter than the historical label: under the standard extension 6 of the 12 pass, 4 fall short, and 2 reach the wall-clock limit before a ratio can be computed. The comparison is therefore 6 to 0, not 12 to 0.
- **H4.** Horizon semantics change the outcome in **12 of 12** accelerating cities, by $-23.9\%$ to $-97.2\%$ of Day-400 score, and in 17 of all 32 runs by more than 10% (Appendix A). The effect can reverse: `neon-solo-01-b`, which is not one of the twelve, gains 1,065% when its reopened rules are held shut.
- **Any positive horizon is enough.** Holding `days_left` at 30 reproduces the standard extension to within 1.3% in all 10 accelerating cities that complete both branches. What matters is whether the guard is open, not how much time it reports.
- **Fixed cutoffs hide capacity.** `opus56-castle-solo-01-a` builds nothing in Act II, and its software adds 0.024% of post-inference gain. With its fixed cutoffs neutralized it adds 94,015 buildings and reaches 36.24x its Day-100 score by Day 303, when the replay hits its wall-clock limit; the unmodified city reaches 24.65x by Day 400.

We do not read a closed guard as an error. An agent told that the world ends on Day 100 is right to stop investing. The finding is about measurement and transfer: two programs that are indistinguishable during evaluation can behave oppositely when the horizon moves, and a benchmark that silently extends the horizon rewards one idiom over the other. For this reason, Headcount Bench reports `true_horizon` as the primary Act II condition and `shipped_d400` as a horizon-shift transfer test.

![Figure 4](../../research-runs/eridu-scientific-release/figures/fig4.png)

**Figure 4. Horizon semantics and the accounting split.** A: Act II multiple (Day 400 over Day 100, log scale) under the standard extension and with `days_left` held at 0, for 15 representative trajectories. Asterisks mark branches stopped at the wall-clock limit, whose multiples are taken at their last completed day. The dotted line shows the Claude Opus 5.6 solo with fixed cutoffs neutralized. B: composition of program-added wealth, as shares of total absolute flow, for ten cities; labels give the net $\Delta S_{\text{prog}}$ and new buildings.

### 4.5 The liquidation mirage (C-10)

Total wealth can suggest institutional value where no capital was created. In all 26 Gemini Helium runs, programs add **zero** buildings during Act II. Measured without inventory, they still appear responsible for a median 70.5% of post-inference gain (range 41.3% to 92.8%). The split explains why. In 23 of 26 runs $\Delta I$ is negative, and in 16 of 26 the entire effect is inventory turned into coin with no change in building value; in the others, castle, monument, or upgrade book value or additional output also contributes. The conversion can lose money: in `helium-castle-n10-01`, programs raise wealth excluding inventory by 572,324 and lower total wealth by 104,071 ($-7.4\%$ of gain).

Any single share can mislead, including $\text{IVA}_{\text{buildings}}$, the share of new building value due to software. In none of our 52 audited pairs did a program-deleted city add a building, so that ratio is always 0 or 1. We therefore report the level of $\Delta B$ beside it.

### 4.6 A predictor that shrinks out of sample (C-11, revised)

An earlier five-feature logistic model, internally called `s7`, separated accelerating from non-accelerating cities with ROC-AUC 0.979 in leave-one-model-out validation (179 continuations, 12 positive). Frozen and applied to 33 labeled runs added afterwards, it falls to **0.8548**, with average precision 0.243 and recall of 0% at the 0.5 threshold. A single feature, workers staffing Guild Halls per agent, scores 0.9194. The external set has only 2 positives, so neither value is precise, and one negative label belongs to a run whose replay stopped before a ratio could be computed. We no longer describe the model's features as prerequisites for acceleration.

---

## 5. Reuse Failure, Network Nulls, and Compact-Model Transfer

### 5.1 The code-reuse wall, and why reuse would not have helped (H9)

Eighteen unguided multi-agent runs published 110 library entries, which were visible in 3,485 accepted wakes. Agents inspected none of them and imported **0 of 3,485** (0.000%). In two further runs with explicit reuse guidance, agents made 70 foreign imports over 164 exposed wakes, so the interface works.

This looks like wasted opportunity. To test that, we took the 26 published rules that were still runnable at Day 100 (17 runs, 4 model families), installed each in every non-importing seat of its own city, and replayed to Day 400. **None** gained more than 1%, 10 (38.5%) stayed within 1%, and **16 (61.5%) lost more than 1%**. The median effect is $-1.69\%$ and the worst is $-42.55\%$. Most of these rules sell goods to outside buyers, so several seats running the same rule may compete for the same demand; we have not isolated this mechanism. Several rules also share a host city and give identical effects, so the 26 grafts are not independent.

The result changes the interpretation of non-adoption without making it a considered choice. Agents never inspected the library, so they cannot have judged it. What the data show is that copying without adaptation would have hurt more often than it helped. The missing behavior is inspection followed by adaptation, as in skill-library systems that refine code before reuse [@wang2023voyager].

![Figure 5](../../research-runs/eridu-scientific-release/figures/fig5.png)

**Figure 5. Reuse and network audits.** A1: published entries, exposed wakes, inspections, and imports in 18 unguided runs, with the 2 guided runs for comparison. A2: Day-400 effect of grafting each of 26 published rules into its non-importing peers; the red line is the median and the grey band is plus or minus 1%. B1: observed disagreement between the top Talk seat and the top Automated Trade seat (red) against a tie-aware permutation null (grey, mean and 95% interval) in five overlapping slices. B2: share of 69 large cities with at least three active edges in each layer.

### 5.2 Communication hubs: a withdrawn claim (H6 and C7, falsified)

We log four interaction layers: direct messages (Talk), cross-seat program dependencies (Policy Web), manual transfers (Direct Trade), and policy-driven transfers (Automated Trade). An earlier draft of this work argued that the most central seat in conversation is rarely the most central in automated trade, and took this as evidence that chat is separate from control. The observation does not survive a null model.

Across 69 runs with $N \in \{10,20\}$ there are 237 run-days, from 35 runs, on which all four layers are active. The top Talk and top Automated Trade seats differ on **85.0%** of them. Under a permutation null that respects ties, they would differ on **92.7%** [89.8%, 95.5%]. Observed disagreement is below chance ($p = 1.000$ for the hypothesis that it exceeds the null). With 10 or 20 seats, two unrelated rankings rarely share a leader. Summed over 100 days and corrected for measurement reliability, Talk and Automated Trade are modestly positively correlated (median $\rho = +0.213$).

Centrality also fails to predict causal importance (C7). In the four cities where we have exact counterfactual seat effects (35 seats), the correlation between Automated Trade volume and seat effect is 0.00, $-0.59$, $+0.10$, and $-0.16$. No layer is consistent. In `opus56-castle-n5-01`, simple Day-100 wealth does better than any network measure ($+0.90$, $n=5$ seats). Monitoring tools should not use network position as a proxy for influence.

**What survives.** The mix of layers shifts steadily over time. Between Day 10 and Day 90, the share of large cities with active Talk falls from **55% to 6%**, active Policy Webs rise from **28% to 58%**, and Automated Trade rises from **17% to 39%**. Coordination moves from messages into programs. Early Talk ties weakly anticipate later program ties, as Conway's law would suggest [@conway1968committees]: cosine similarity exceeds its permutation null by 0.033, and 18.5% of 54 cities are individually significant at 0.05.

### 5.3 Compact models: cheaper, and worse than silence (Stage B)

Stage B pairs `Qwen3.5-9B` with `SmolSwarm-9B`, a version self-distilled on collaborative mathematics [@tunstall2026smolswarm]. The design covers 10 seeds (311 to 320) at $N=1$ and $N=4$, for 40 runs. Both models were served in unquantized BF16 through a harness without free-text chat.

**Efficiency transfers (C-15).** At $N=4$ the distilled model uses 0.573x the output tokens ($-42.7\%$), has 0.378x the rejected program edits, and scores 1.686x as much per thousand output tokens. It wins 10 of 10 seeds on each measure ($p = 0.00195$, the smallest value the test allows). Total score does not differ ($p = 0.275$).

**Competence does not.** **36 of 40** runs score below agents that return empty replies, and 35 of 40 remain below that floor at Day 400. The efficiency gain is real, but it is an improvement in the cost of underperforming a null policy.

**An accounting correction (C-16).** Our preregistered measure of non-inventory wealth, $X_t = (W_t - W_0) - I_t$, subtracts final inventory without restoring the initial inventory contained in $W_0$. It is biased by $-86$ per seat. The corrected quantity is

$$\Delta K_t = (W_t - I_t) - (W_0 - I_0) = X_t + 86N .$$

Runs with a negative value fall from 38 of 40 under $X_{100}$ to **8 of 40** under $\Delta K_{100}$. The $N=4$ efficiency contrast changes from $-0.905$ ($p = 0.0117$, apparently favoring the base model) to $+0.225$ ($p = 0.4395$, no difference). We report both, and we withdraw the claim that most compact runs destroy non-inventory capital. The passive-floor result uses total score and is unaffected.

**Table 5. Stage B at $N=4$, 10 paired seeds.** Ratios are geometric means; $p$-values are exact two-sided sign-flip tests over $2^{10}$ assignments.

| Endpoint | Qwen3.5-9B | SmolSwarm-9B | Contrast [95% CI] | $p$ |
|:--|--:|--:|:--|--:|
| Output tokens | 229,273 | 131,904 | 0.573x [0.523, 0.629] | 0.00195 |
| Rejected program edits | 261.7 | 99.9 | 0.378x [0.330, 0.434] | 0.00195 |
| Score per 1k output tokens | 7.81 | 13.31 | 1.686x [1.505, 1.890] | 0.00195 |
| Day-100 score (passive floor: 2,424) | 1,795.2 | 1,723.0 | -72.2 [-221.0, +76.6] | 0.275 |
| $X_{100}$ per 1k tokens (legacy) | -0.64 | -1.55 | -0.905 [-1.502, -0.308] | 0.0117 |
| $\Delta K_{100}$ per 1k tokens (corrected) | +0.86 | +1.09 | +0.225 [-0.411, +0.861] | 0.4395 |
| Runs below passive floor, Day 100 | 9 / 10 | 9 / 10 | | |

At $N=1$, 10 of 10 base runs and 8 of 10 distilled runs are below the floor of 606.

![Figure 6](../../research-runs/eridu-scientific-release/figures/fig6.png)

**Figure 6. Efficiency, floors, and effective work.** A: paired seeds at $N=4$. The distilled model earns more per token (left), but 18 of 20 runs score below the passive floor of 2,424 (right). B: non-inventory change at Day 100 under the legacy measure $X_{100}$ and the corrected measure $\Delta K_{100}$. C: Day-100 score against effective generated work for 264 frontier runs; large markers are model medians, and the dashed line joins the medians on the efficient frontier.

---

## 6. Related Work, Limitations, Ethics, and Roadmap

### 6.1 Related work and concessions

**Coordination loss is established.** Per-capita losses in groups are a century-old finding [@ringelmann1913], and software engineering reached a similar conclusion [@brooks1975mythical]. Recent work documents it for language-model teams [@kim2026scaling; @khatua2026cooperbench; @cemri2025mast; @bertalanic2026ringelmann; @fortuna2026scaling], including under equal token budgets [@tran2026equalbudget] and in internal deployments [@wang2026anthropic_scaling]. We contribute its dependence on horizon and a growth-based statistic, not its discovery.

**Two contemporaries are closest.** SwarmWorld [@pal2026swarmworld] showed first that homogeneous agents in a persistent world differentiate and reuse executable artifacts built by peers, with roughly 95% implicit reuse through spatial observation. RELIC and its companion position paper [@du2026relic; @du2026agenticsociology] showed first that governance enforced at runtime can reverse coordination loss (79.1% success, against 66.3% solo and 59.1% for plain peer chat on CooperBench) and that executable rules survive full member turnover better than prose (41.2% against 34.6%). In RELIC, new agents take over. In our Act II, no agent ever wakes again. Table 6 sets out the boundary.

**Table 6. Boundary with the closest prior work.**

| Dimension | SwarmWorld | RELIC / Agentic Sociology | OpenERiDU |
|:--|:--|:--|:--|
| Setting | Persistent spatial world | Runtime-enforced organizational rules | Closed, rivalrous economy with integer accounting |
| Executable artifacts | Yes, evaluated by a simulator (**priority**) | Yes, enforced as gates (**priority**) | Yes, metered policies |
| Peer reuse | About 95%, implicit, by spatial encounter (**priority**) | Rules inherited by successors (**priority**) | 0 of 3,485 by voluntary library import |
| After original agents stop | Disturbance tests with an active society | Replacement agents continue | No inference for 300 days |
| Voluntary sleep as a cost trade-off | No | No | Yes |
| Causal credit | Not a focus | Ablations across conditions | Exact program deletion, seat Shapley values, rule transplants |
| Horizon semantics varied | No | No | Five replay conditions |
| Scale | Homogeneous populations | Pair and organization benchmarks | $N \in \{1,2,3,5,10,20\}$, 264 frontier runs |

We concede priority on four points: stigmergic executable controllers (SwarmWorld); executable governance over prose handover (RELIC); sublinear or negative team scaling (the studies cited above); and the value of shared workspaces over rich messaging, together with separate accounting for generated work [@shi2026decentralized; @zhou2026autoresearch]. We claim six contributions: the zero-inference continuation; the three-way accounting audit; exact seat-level credit by state cloning; horizon-indexed scaling with disjoint solo controls; four logged interaction layers in one economy; and the paired negative results on reuse and compact models.

**Economies and social simulations.** CoffeeBench [@sugiura2026coffeebench] studies a 90-day supply chain negotiated by email. The Factorio Learning Environment [@hopkins2025factorio], TextCraft [@artiles2026textcraft], and A$\tau$A [@vattikonda2026ata] test long-horizon building, strategy, and agent commerce. The AI Economist [@zheng2022aieconomist], Melting Pot [@agapiou2022meltingpot], and GovSim [@piatti2024govsim] study policy design, social generalization, and shared resources. None continues agent-written programs without inference under exact deletion.

**Credit and training.** Our replays apply difference rewards [@wolpert2001optimal] and counterfactual baselines [@foerster2018coma] to programs rather than actions. Related work uses counterfactual credit to train teams [@wang2026como; @li2026ccpo; @chen2026trace] and trains swarms directly [@yarats2026hydra; @jha2026s3; @xu2026mpt_preprint]. Adaptive inference control [@he2026mosaic] is a complementary way to spend fewer wakes.

**Institutions.** We use "institution" in the sense of durable rules that structure interaction [@north1990institutions; @ostrom1990governing]. Our network analysis follows multilayer methods [@kivela2014multilayer], and the search for a stable group-level trait echoes work on human collective intelligence [@woolley2010collective].

### 6.2 Limitations

1. **Replication is uneven.** Claude Opus 5.6 has one seed and one run per team size. Its retention, its ignition result, and the Shapley analysis in Section 4.2 describe single cities. Most standard team cells have two seeds, and solo-conditional intervals exclude team variance.
2. **The analysis is exploratory.** Only Stage B used a paired confirmatory design.
3. **Harness and model are confounded.** Laboratories were run through different command-line clients. Differences between models may partly reflect clients. A single model run through two harnesses would bound this effect; we have not done it.
4. **One guided run enters a pooled estimate.** The Neon row in Table 3 and the regression in Section 3.2 include one $N=10$ run later found to carry library-reuse guidance (`neon-gen1-n10-s101`). It is not used in Table 2 or in the unguided counts of Section 5.1.
5. **One pilot is only a pilot.** A single run without free-text chat (`sol-policyonly-n5-01`) falls within seed variation. We draw no conclusion about removing chat.
6. **Prices are fixed.** Act II wealth is mostly inventory in several large cities. A market with falling prices would lower those totals, which is why we report the three-way split.
7. **Counterfactuals depend on their definition.** Removing one seat's programs also removes signals that others read. We rebuild the dependency graph after each deletion; a naive deletion that does not can make every seat look essential.
8. **Censoring.** Three of 52 deletion pairs and 12 of 128 horizon branches stopped at a wall-clock limit. In two of the twelve accelerating cities the standard branch was cut short, so its decline under the original horizon is understated.
9. **Token metering varies by provider.** Where reasoning tokens are ambiguous we give bounds instead of a point value.

### 6.3 Ethics and broader impact

The environment is synthetic. It involves no human participants, personal data, real funds, or external network actions. Better measurement of unattended agent programs helps oversight, because it shows when such programs stop, liquidate, or keep expanding. The same measurements could be used to optimize autonomous systems for persistence with less supervision. We limit this risk by releasing a closed game economy rather than tools that act on real systems. Our network result carries a direct caution: conversation logs and network position are both poor guides to which agent's programs matter. Reported model differences concern this environment and one configuration per model, and should not be read as general rankings.

### 6.4 Headcount Bench and the private-world roadmap

Public rules and a fixed 100-day horizon invite memorization, and the Deadline Constant shows that a fixed horizon is itself a confound. The benchmark version therefore adds three layers.

1. **Salted rule tables.** Prices, recipes, and costs are perturbed per world from a secret salt, subject to an automated check that the scripted bot still beats the passive floor.
2. **Randomized horizons.** The active phase lasts $T \sim U[70,130]$ days, followed by a zero-inference phase under several horizon semantics.
3. **A second skin.** An isomorphic supply-chain version keeps the mathematics and changes every name, so that a gap between skins indicates reliance on vocabulary.

Results are reported as a five-number profile: log solo wealth, growth-rate retention, score per thousand generated tokens, true-horizon building value due to software (share and level), and agency value over the passive floor. We advise against ranking by raw wealth; a profile also fits recent proposals to describe general capability along several cognitive faculties [@burnell2026agi_cognitive]. A container specification for the Harbor task format, with an offline verifier, accompanies the release. The private worlds, second skin, and unified interface harness are specified but not yet built.

Our next experiments, in order, are: completing the $N=20$ Claude Opus 5.6 run and adding solos and a second seed; standard-framing GPT-6.3 Astra runs at $N \in \{1,5,10\}$; a two-harness control; a five-seed chat ablation with a study of adapted reuse; and a ten-world confirmatory grid on private horizons.

---

## 7. Conclusion

How well a team of agents scales depends on when one looks, and what it leaves behind depends on how its programs represent time. In OpenERiDU, early team gains fade as compounding begins, growth-rate retention is similar across models of very different ability, and apparent post-inference acceleration vanishes when the original horizon is restored. Simple controls did much of the work: an agent that never replies, a rule that does nothing, a permutation of labels, and a ledger that must balance. Several of our own earlier claims failed against them. We suggest that evaluations of agent teams report the horizon, the null policy, and the state of the world after the models go quiet.

---

## Reproducibility Checklist (NeurIPS / ICLR Datasets and Benchmarks)

1. **Claims.** *Do the abstract and introduction reflect the contributions and scope?* **Yes.** Each empirical claim maps to an entry in `claims_ledger.csv` with status and evidence path (Appendix B). Falsified and demoted claims are named as such.
2. **Limitations.** *Are limitations discussed?* **Yes.** Section 6.2.
3. **Theory.** *Are assumptions and proofs given?* **Not applicable.** The accounting identity, Shapley efficiency, and the $\Delta K_t$ correction are stated in full and checked numerically.
4. **Experimental reproducibility.** *Is there enough information to reproduce the main results?* **Yes** for every counterfactual, statistical, and accounting result, which run offline from archived states. **Partially** for frontier Act I trajectories: hosted models may change or be withdrawn, so we release the trajectories themselves.
5. **Open access to data and code.** *Are they provided?* **Yes, on release.** The package [@openeridu2026] contains the frozen engine, the 304 trajectories, the replay scripts, and all derived tables under the MIT license. The final archive link and commit hash are to be inserted at submission.
6. **Experimental details.** *Are settings specified?* **Yes.** Sections 2 and 5.3 and the endpoint dictionary. Stage B uses `vLLM 0.35.0`, BF16 without quantization, temperature 1.0, top-p 1.0, top-k 40, thinking disabled, and a limit of 8,192 output tokens.
7. **Statistical significance.** *Are error bars defined?* **Yes.** Each table states its interval type and what it excludes. Single-seed cells carry no interval or are marked. No correction for multiple comparisons is applied to the exploratory frontier analyses.
8. **Compute resources.** *Are they reported?* **Partially.** Stage B ran on one NVIDIA RTX PRO 6000 Blackwell GPU. Counterfactual replays are CPU-only with no inference; per-branch run times are in the released tables. Token and wake counts for each frontier run are in `ledger/resource_ledger.csv`; provider-side hardware is unknown.
9. **Code of ethics.** *Does the work conform?* **Yes.** Section 6.3.
10. **Broader impacts.** *Are positive and negative impacts discussed?* **Yes.** Section 6.3.
11. **Safeguards.** *Are safeguards described for high-risk assets?* **Not applicable.** No model weights are released, and policies execute only inside the simulated economy.
12. **Licenses for existing assets.** *Are owners credited and terms respected?* **Yes.** Models and prior benchmarks are cited. Redistribution of hosted-model outputs is subject to each provider's terms and will be confirmed before the archive is made public.
13. **New assets.** *Are they documented?* **Yes.** `manifest.json`, `endpoint_dictionary.md`, `claims_ledger.csv`, and `ledger/errata_ledger.csv`. Machine-readable Croissant metadata is required by the track and will be added before submission.
14. **Crowdsourcing and human subjects.** **Not applicable.**
15. **Institutional review.** **Not applicable.** There are no human participants.
16. **Use of language models.** *Is their use declared?* **Yes.** Language models are the objects of study. Language-model agents were also used to write and run the audit scripts, cross-check results, and draft the text. Every reported number is tied to a released file, and the authors are responsible for the content.

**Reproducing the main results offline.** All scripts are in `research-runs/eridu-scientific-release/` and require no API keys.

| Result | Script | Output |
|:--|:--|:--|
| Parity curves, wake and token normalization | `census/census_01_extract_and_curves.py` | `census/s_by_day_all_models.csv`, `census/wake_token_crossover_h1.csv` |
| Growth retention and ignition lag | `census/census_02_growth_and_lag.py` | `census/growth_retention.csv`, `census/phase_lag_decomposition.csv` |
| Split-bank denominator check | `census/census_03_denominator_and_controls.py` | `census/split_solo_bank_c3.json` |
| Three-way accounting split | `clockwork/task1_3way.py` | `clockwork/act2_3way_decomposition.csv` |
| Horizon counterfactuals and guard catalog | `clockwork/task2_horizon_counterfactuals.py`, `clockwork/task2_scan_guards.py` | `clockwork/horizon_counterfactuals.csv`, `clockwork/day_guard_catalog.csv` |
| Shapley values and factorial | `clockwork/task3_shapley_factorial.py` | `clockwork/opus56_n5_shapley.csv`, `clockwork/opus56_n5_factorial.json` |
| Rule transplants | `clockwork/task4_transplant.py` | `clockwork/transplant_matrix.csv` |
| External validation of the predictor | `clockwork/task5_external_val.py` | `clockwork/predictor_external_val.json` |
| Network nulls | `switchboard/01_multilayer_network_audit.py` | `switchboard/hub_null_results.json` |
| Reuse exposure and graft value | `switchboard/02_reuse_exposure_audit.py`, `switchboard/05_h9_graft_value.py` | `switchboard/reuse_exposure_audit.csv`, `switchboard/h9_graft_value.csv` |
| Stage B audit | `ledger/audit_stage_b.py` | `ledger/stage_b_summary.json` |

---

## Appendix A. Horizon Counterfactuals

**Table A1. Standard extension against the original horizon.** Multiples are Day-400 score over Day-100 score. The ratio compares growth over Days 250 to 400 with growth over Days 100 to 250. A double dagger marks a standard branch that reached the wall-clock limit (Day 290 for `astra-castle-n20-02` and Day 234 for `astra-castle-n3-02`); its multiple is a lower bound and its ratio is undefined. Source: `clockwork/horizon_counterfactuals.csv`.

| Run | $N$ | Multiple, standard | Multiple, `days_left = 0` | Change in final score | Ratio, standard | Ratio, `days_left = 0` |
|:--|--:|--:|--:|--:|--:|--:|
| *Twelve historically accelerating cities* | | | | | | |
| `astra-castle-n3-01` | 3 | 35.61 | 4.02 | -88.7% | 3.0212 | 1.2521 |
| `astra-castle-n3-02`$^\ddagger$ | 3 | 67.08 | 34.51 | -48.5% | | 1.0018 |
| `astra-castle-02` | 5 | 37.10 | 18.83 | -49.3% | 1.7278 | 1.0009 |
| `astra-castle-n10-01` | 10 | 26.61 | 7.70 | -71.1% | 1.4575 | 1.0460 |
| `astra-castle-n10-02` | 10 | 55.65 | 23.31 | -58.1% | 1.3516 | 0.9734 |
| `astra-castle-n20-02`$^\ddagger$ | 20 | 40.97 | 31.19 | -23.9% | | 1.0115 |
| `astra-contrib-n2-01` | 2 | 53.74 | 1.53 | -97.2% | 1.2950 | 0.0215 |
| `sol-solo-01-a` | 1 | 33.48 | 14.78 | -55.9% | 1.0780 | 0.9997 |
| `sol-solo-01-b` | 1 | 116.48 | 17.05 | -85.4% | 2.5858 | 1.0012 |
| `sol-solo-02-a` | 1 | 48.34 | 18.93 | -60.8% | 1.2087 | 1.0022 |
| `sol-castle-04` | 5 | 17.65 | 12.49 | -29.2% | 1.2931 | 1.0012 |
| `sol-castle-n20-01` | 20 | 17.94 | 10.42 | -41.9% | 1.5649 | 1.0007 |
| *Other runs discussed in the text* | | | | | | |
| `opus56-castle-n5-01` | 5 | 88.67 | 26.25 | -70.4% | 1.6616 | 1.2031 |
| `opus56-castle-n3-01` | 3 | 34.80 | 14.46 | -58.5% | 1.5251 | 1.0029 |
| `opus56-castle-solo-01-a` | 1 | 24.65 | 24.65 | 0.0% | 1.0023 | 1.0023 |
| `neon-solo-01-b` | 1 | 1.78 | 20.76 | +1,065.2% | 0.0424 | 0.9945 |
| `helium-castle-n10-01` | 10 | 5.62 | 5.62 | 0.0% | 0.8853 | 0.8853 |

**Table A2. Selected three-way splits of program-added wealth.** Source: `clockwork/act2_3way_decomposition.csv`.

| Run | $\Delta S_{\text{prog}}$ | $\Delta B$ | $\Delta C$ | $\Delta I$ | New buildings | $\text{IVA}_{\text{gain}}$ |
|:--|--:|--:|--:|--:|--:|--:|
| `opus56-castle-n5-01` | +150,542,286 | +4,274,911 | +16,434,091 | +129,833,284 | 36,723 | 78.1% |
| `astra-castle-n10-02` | +86,655,809 | +15,653,165 | +8,684,407 | +62,318,237 | 65,244 | 62.0% |
| `opus56-castle-n3-01` | +16,172,199 | +732,205 | +1,827,810 | +13,612,184 | 3,280 | 60.6% |
| `sol-solo-01-b` | +10,212,534 | +328,141 | +1,127,086 | +8,757,307 | 3,104 | 86.3% |
| `opus56-castle-solo-01-a` | +22,479 | 0 | +53,925 | -31,446 | 0 | 0.024% |
| `helium-castle-n10-01` | -104,071 | +348,096 | +224,228 | -676,395 | 0 | -7.4% |
| `opus56-castle-n10-01` | -336,551 | +1,851,004 | +192,663 | -2,380,218 | 927 | -2.2% |

---

## Appendix B. Claim Status

**Table B1. Status of audited claims.** Condensed from `claims_ledger.csv`, which gives the estimator and evidence path for each.

| ID | Claim tested | Status | Where |
|:--|:--|:--|:--|
| C-01 | Canonical corpus inventory | Revised | 2.4 |
| C-02 | Early team advantage, late loss (H1) | Revised | 3.1 |
| C-03 | Growth-rate retention is a stable model trait (H2) | Survived | 3.2 |
| C-04 | Capability and retention decouple beyond denominator coupling (C3) | Survived | 3.2 |
| C-05 | Ignition lag and compounding loss are distinct routes | Survived | 4.1 |
| C-06 | A Guild Hall rule alone starts compounding (H5) | Falsified | 4.3 |
| C-07 | Act II acceleration is independent of the horizon extension (H3) | Falsified | 4.4 |
| C-08 | Horizon semantics determine Act II outcomes (H4) | Survived | 4.4 |
| C-09 | Concentrated seat credit and capacity-by-horizon interaction (C4) | Survived | 4.2 |
| C-10 | Three-way split exposes liquidation | Survived | 4.5 |
| C-11 | Frozen predictor generalizes at 0.979 (C8) | Revised | 4.6 |
| C-12 | Hub disagreement exceeds chance (H6) | Falsified | 5.2 |
| C-13 | Centrality predicts causal seat influence (C7) | Falsified | 5.2 |
| C-14 | Non-adoption of peer code is irrational (H9) | Revised | 5.1 |
| C-15 | Token savings transfer; passive floor is not reached | Survived | 5.3 |
| C-16 | Most compact runs destroy non-inventory capital | Falsified | 5.3 |
| C-17 | Model ranking at Day 100 is robust to inventory valuation (H7) | Survived | 3.3 |
| C-18 | Labor and capital strategies separate models | Survived | 3.3 |
| C-19 | Single-run pilot and record claims | Demoted | 6.2 |
| C-20 | Bibliography accuracy | Revised | `references_v2.bib` |

---

## References

Citation keys resolve to `docs/paper/references_v2.bib`.
