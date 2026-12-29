---
title: "When the Minds Go Quiet: Horizon-Dependent Collective Scaling and Counterfactual Institutional Persistence in Multi-Agent LLM Economies"
author: "Open ERiDU Contributors"
bibliography: references_v2.bib
---

# When the Minds Go Quiet: Horizon-Dependent Collective Scaling and Counterfactual Institutional Persistence in Multi-Agent LLM Economies

**Authors:** Open ERiDU Contributors

**Target track:** NeurIPS / ICLR Datasets and Benchmarks

**Evidence base:** Scientific Release of December 23, 2026 (`research-runs/eridu-scientific-release/`). Claim identifiers (`C-01` to `C-20`) refer to `claims_ledger.csv`; hypothesis identifiers (`H1` to `H9`) refer to its falsification gates. Runs completed after the freeze (December 25 to 29, 2026) appear only in Appendix E, or in passages marked as post-freeze. They carry no claim identifier and enter no pooled statistic.

**Names.** Open ERiDU is the research initiative, Project ERiDU the experimental environment, ERiDU Explorer the interactive 3D viewer (`https://openeridu.com`), and Headcount Bench the benchmark.

---

## Abstract

Multi-agent language-model systems are usually scored while their models are being queried. That leaves two questions open: whether collective gains hold as the horizon lengthens, and whether anything a team builds keeps working once inference stops. We introduce **Project ERiDU**, a deterministic multi-agent economy with exact integer accounting, and **Headcount Bench**, the evaluation protocol built on it. Agents trade, build compounding infrastructure, sleep voluntarily, and write sandboxed executable policies. After Day 100 all inference ends and the saved policies run alone for 300 days. We release 304 complete 100-day trajectories: 264 frontier runs (12 model variants, 4 laboratories) and 40 paired compact-model runs. Cloning Day-100 states and replaying them deterministically separates physical capital from saved software at zero inference cost.

Four findings survive explicit falsification gates. (1) Scaling is horizon-dependent. Three model families exceed solo parity at Day 40 with ten agents, and none of them does at Day 100 under standard framing. Daily growth-rate retention is a more stable summary: two Claude generations whose solo wealth differs by 288x retain 0.64 and 0.61 of solo growth. (2) Post-inference growth depends on how programs encode time. None of 12 historically accelerating cities accelerates when the announced horizon is preserved. In one five-agent city, saved software adds 150.54M in wealth, two seats hold 98.61% of the exact Shapley value, and 136.96M is an interaction between action capacity and horizon semantics. (3) Unguided agents import peer code in 0 of 3,485 exposed wakes, yet grafting 26 published rules without adaptation lowers wealth in 61.5% of cases and never raises it by more than 1%. (4) A self-distilled 9B model cuts output tokens by 42.7%, yet 36 of 40 compact-model runs score below an agent that never replies. We also report the hypotheses that failed, including our own earlier claim about communication hubs. Appendix E reports later runs separately, including one ten-agent city slightly above parity at Day 100 that rests on a single solo run.

---

## 1. Introduction

Teams of language-model agents are now evaluated on software, research, and simulated markets [@khatua2026cooperbench; @zhou2026autoresearch; @sugiura2026coffeebench]. Most of these evaluations end when the models stop being called. A deployed team, however, leaves schedules, scripts, and standing rules behind. Whether those artifacts keep producing value, or quietly stop, is part of what the team accomplished. We call the missing measurement the **post-inference evaluation gap**. Closing it requires control over three confounds.

1. **Horizon.** In a compounding economy, small differences in growth rate become large differences in final wealth, so one end-point ratio mixes early coordination gains with late compounding losses.
2. **Attribution.** If wealth rises after inference stops, the cause may be capital that already existed rather than software the agents wrote. Separating the two requires replaying the same state with the software removed.
3. **Accounting.** Wealth can rise because assets were created or because inventory was sold, and a score without a do-nothing baseline can hide agents that make things worse.

Project ERiDU controls all three. It is a closed economy with integer accounting and a deterministic engine, so any Day-100 state can be cloned and replayed under altered conditions without further inference. Headcount Bench is the protocol on top: matched solo baselines, a passive empty-reply floor, a scripted bot, a two-act design, and a five-number profile in place of a single score.

**Contributions.**

1. **An environment and corpus (Section 2).** Executable agent-written policies in a deterministic economy, with 264 frontier and 40 compact-model trajectories under a frozen manifest.
2. **Horizon-indexed scaling (Section 3).** Parity curves $S(N,t)$ with wake and token normalization, and a growth-rate retention statistic unchanged by multiplicative rescaling of wealth.
3. **Counterfactual institutional persistence (Section 4).** Program deletion, exact $2^5$ seat Shapley values, a capacity-by-horizon factorial, rule transplants, and a three-way accounting split. These isolate the **Deadline Constant**: programs that behave identically during the active phase diverge after it, depending on whether they encode the deadline as a fixed day or as days remaining.
4. **Audits with negative results (Section 5).** We retain an empirical code-reuse wall, report that naive reuse would not have helped, and withdraw two claims about communication networks.

We do not claim to be the first to observe coordination loss, executable agent institutions, or stigmergic reuse; Section 6 states these concessions.

---

## 2. Environment, Zero-Residual Accounting, and the 304-Trajectory Corpus

### 2.1 The economy

A settlement has $N \in \{1,2,3,5,10,20\}$ symmetric seats that share one objective: total settlement wealth at the end of the active phase, net of starting wealth. Raw goods (grain, flax, timber, clay) are processed into bread, cloth, bricks, furniture, and later wine. Houses consume goods and yield workers and taxes. Every seat begins with the same small endowment, including inventory worth $I_0 = 86$ at reference prices. Each seat has three shared daily actions and two policy-only actions. A staffed **Guild Hall** adds policy-only actions and so raises the rate at which saved programs can build. Guild Halls are the main route to compounding growth.

Wealth is the sum of building book value, net coin (coin plus escrow minus debt), and inventory at fixed reference prices:

$$W_t = B_t + C_t + I_t .$$

Construction is booked at reference cost and is score-neutral when it occurs. All quantities are integers. Score recomputation agrees with the engine journal on 264 of 264 frontier runs (`C-01`).

### 2.2 Bounded observation, voluntary sleep, and executable policies

A waking agent receives a size-capped observation. In the 148-run audited visibility cohort, mean roster visibility is 100% up to $N=5$, 66.2% at $N=10$, and 30.2% at $N=20$, so larger teams coordinate with partial information.

Agents write policies in **E-10**, a small typed language with triggers, bounded loops, and a daily budget on evaluated syntax-tree nodes. Policies run every day, including days on which their author sleeps. Sleep is voluntary and costs no inference, which creates a trade-off between labor (staying awake to act) and capital (writing rules and sleeping). Mature settlements may publish policies to a shared library and import those of peers. No frontier run hit the evaluation budget (0 of 262 audited), so compute-limit refusals do not explain the results below.

### 2.3 Two acts and five replay conditions

**Act I** (Days 1 to 100) uses live inference. **Act II** (Days 101 to 400) uses none. We clone the Day-100 state and continue it under one of five conditions:

- `shipped_d400`: the engine's standard extension, which resets the horizon variable from 100 to 400 days.
- `true_horizon`: `days_left` is held at 0, preserving the horizon that agents were told.
- `rolling_30d`: `days_left` is held at 30.
- `guard_neutralized`: static comparisons of the form `day < 99` are replaced by true.
- `program_deleted`: all policies, signals, and pending edits are cleared, while physical and financial state is kept.

Program-added wealth is $\Delta S_{\text{prog}} = S_{400}^{\text{intact}} - S_{400}^{\text{deleted}}$. Our primary share is

$$\text{IVA}_{\text{gain}} = \frac{S_{400}^{\text{intact}} - S_{400}^{\text{deleted}}}{S_{400}^{\text{intact}} - S_{100}},$$

reported with the exact split $\Delta S_{\text{prog}} = \Delta B + \Delta C + \Delta I$. Our replays match 31 of 31 cached intact and 31 of 31 cached deleted results to the integer, and the split holds in 52 of 52 audited pairs. Three of those pairs reached a wall-clock limit before Day 400 and are excluded from Day-400 claims.

![Figure 1](../../research-runs/eridu-scientific-release/figures/fig1.png)

**Figure 1. Protocol.** Act I runs live inference for 100 days with bounded observation and four logged interaction layers. The Day-100 state is then cloned and continued without inference (four of five replay conditions shown; `rolling_30d` is described in the text). Controls appear along the bottom.

### 2.4 Corpus

The frozen manifest covers 280 run directories, of which 264 are complete 100-day frontier runs from 12 requested model variants and 4 laboratories: 167 under the standard prompt, 94 under a cooperative-contribution prompt (`contrib`), and 3 with special prompts, identified by the hash of the system prompt. The 40 compact-model runs (Stage B) form a separate paired design and are never pooled with the frontier corpus. Appendix B gives the breakdown by model and lists the other 16.

### 2.5 Controls and statistical protocol

**Passive floor.** Agents that return empty replies score 606 at $N=1$ and 2,424 at $N=4$ on Day 100, and 2,412 and 9,648 on Day 400. Agency value is $\text{AV}_N(t) = V_N^{\text{agent}}(t) - V_N^{\text{passive}}(t)$; a negative value means the agents did worse than doing nothing.

**Scripted bot.** StewardCastle, a deterministic heuristic, attains Day-100 parity between 1.048 and 1.069 for $N \in \{2,3,5,10,20\}$. The environment does not mechanically prevent teams from reaching solo parity.

**Effective work.** Following @zhou2026autoresearch, we count newly generated output and reasoning tokens and keep cached prompt reads separate. We count committed wakes, not accepted attempts; the two differ in 54 of 264 runs.

**Uncertainty.** Bootstraps resample runs within world seed and never treat days or seats as independent. Stage B contrasts use exact sign-flip tests. Several analyses were designed after the frontier corpus had been inspected, so frontier results are descriptive: "survived" means that a claim passed a stated gate on this corpus, not that it was preregistered. In the frozen corpus, Claude Opus 5.6 and GPT-6.3 Astra are single-seed cohorts and are marked wherever they appear.

---

## 3. Horizon-Dependent Collective Scaling

### 3.1 Parity depends on when it is measured (H1, revised)

For matched seeds, let $\overline{V}_{N,s}(t)$ be mean score over replicates. Parity is

$$S(N,t) = \frac{\sum_{s} \overline{V}_{N,s}(t)}{N \sum_{s} \overline{V}_{1,s}(t)} .$$

At Day 40, ten-agent teams exceed parity under standard framing for GPT-6.2 Sol (1.592), Gemini Helium (1.353), and Gemini 4 Hydrogen (1.114). By Day 100 all three are below it (Table 1). The scripted bot moves the other way, from 0.96 to 1.07, so the decline is not a property of the environment.

Part of the early advantage is extra effort. Per committed wake, Sol falls to 0.945 and Hydrogen to 0.585, because their teams wake 1.72 and 1.67 times as often per agent as their solos. Among cells whose raw Day-40 parity exceeds 1.0, only Gemini Helium also exceeds 1.0 under both normalizations (1.125 per wake and 1.381 per token). The late decline is common but not universal: under `contrib` framing, Hydrogen remains above parity at Day 100 (1.427), although its per-wake ratio is 0.589. The frozen corpus has no standard-framing GPT-6.3 Astra run. Runs completed later include one ten-agent city at $S = 1.061$ on Day 100, with one team run and one solo run (Appendix E.1).

**Table 1. Parity at $N=10$.** Brackets are 95% solo-conditional bootstrap intervals, which exclude team-side variance. A dagger marks a single-seed cohort with one team run and one solo run.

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

**Figure 2. Horizon dependence and growth retention.** Left: ten-agent parity by day under standard framing; the grey dashed line is the scripted bot. Middle: Day-40 parity in raw form, per wake, and per output token. Right: growth-rate retention over $N \in \{3,5,10\}$ with 95% bootstrap intervals; faint dots are runs. Claude Opus 5.6 uses one seed.

### 3.2 Growth-rate retention separates models more cleanly than wealth ratios (H2)

End-point ratios exaggerate small differences in compounding, a known hazard of nonlinear metrics [@schaeffer2023mirage]. We therefore compare growth rates. With $r_i = \frac{1}{50}\ln\left(V_i(100)/V_i(50)\right)$, retention is $\rho_r = \overline{r}_{\text{team}} / \overline{r}_{\text{solo}}$, pooled over $N \in \{3,5,10\}$. Multiplying a model's wealth by a constant leaves $\rho_r$ unchanged. The statistic is not invariant to team size: with model-by-framing effects, $\beta_{\log N} = -0.00439$ ($t = -8.41$, $n = 233$), so growth falls as teams get larger.

**Table 2. Growth-rate retention over Days 50 to 100, standard framing unless noted.** The dagger marks a single-seed cohort whose interval reflects team runs only.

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

Retention clusters by model rather than by capability. Claude Opus 5.6 is 288 times richer than Claude Opus 5.5 when working alone, yet the two retain nearly the same share of solo growth (0.61 and 0.64). GPT-6.3 Astra retains 0.88 under `contrib` framing, but with one solo and one team run this does not establish a generational gain. Excluding the one pooled run later found to carry library-reuse guidance (`neon-gen1-n10-s101`) moves Neon's retention only from 0.8066 to 0.8100, the team-size effect to $t = -8.359$, and the Guild Hall coefficient of Section 4.1 (`log1p_gh60`) to $t = +13.89$.

**Post-freeze addition.** `opus56-castle-n20-01` finished after the corpus freeze and enters no pooled statistic. Its Day-100 score of 6,182,851 is 1.54 times the seed-1 solo `opus56-castle-solo-01-a` (4,017,902), a per-agent parity of $S = 0.077$. The standard extension reaches 119,416,823 on Day 400 (1.21 times that solo); other replay conditions have not been run for this city. Appendix E.2 reports the completed two-seed Claude Opus 5.6 grid (14 runs including two solo replicates per seed) and the first Claude Sonnet 5.6 standard grid (9 completed runs).

**Denominator check (C3).** Solo wealth appears in the denominator of $S$, so a negative relation between capability and parity could be mechanical. Using disjoint halves of each solo bank for capability and denominator, the correlation between log solo wealth and log $S(10,100)$ across 10 model-framings moves only from $-0.496$ to $-0.465$ (Appendix C). Shared-denominator coupling does not explain the relation. Absolute wealth should still accompany $S$: Helium's Day-100 parity rises from 0.803 to 0.932 between framings mainly because its solo mean falls from 29.8k to 24.4k.

### 3.3 Labor and capital (C-18)

Models with similar parity reach it in different ways. At $N=10$ under standard framing, Gemini Helium is awake on 98.4% of agent-days and GPT-6.2 Sol on 24.9%. Median score per wake is 228.6 for Helium (all four $N=10$ runs) and 3,149.4 for Sol; the single Claude Opus 5.6 run is awake 42.0% of the time and earns 3,445.5 per wake. We call the first pattern intelligence used as labor and the second intelligence used as capital. The labels describe strategy, not skill: the one ten-agent GPT-6.3 Astra run (`contrib`) is awake on 100% of agent-days and earns 35,002 per wake. Re-scoring all 264 runs with inventory at 0% to 100% of reference price leaves the ranking of model medians nearly unchanged (Spearman at least 0.979; `C-17`).

---

## 4. Collapse Mechanisms and Counterfactual Institutional Persistence

### 4.1 Two routes to late collapse (C-05)

GPT-6.2 Astra and Claude Opus 5.6 both lose most of their solo advantage in teams, but the losses begin at different points.

- **Ignition lag (GPT-6.2 Astra).** Teams of 3, 5, and 10 build their first Guild Hall 18.4, 18.9, and 10.4 days later than solos, whose mean is Day 26.1. At $N=20$ the lag is 0.4 days and retention rises to 0.86. Astra teams also compound more slowly after ignition, so lag is an additional loss rather than the whole explanation.
- **Compounding loss without lag (Claude Opus 5.6, one seed).** Teams build their first Guild Hall on Days 22 to 24, against Day 24 for the solo. They then accumulate 8.8 Guild Halls per agent at $N=10$ by Day 100, against 4,606 for the solo, and growth falls from 10.11% to 5.16% per day. These counts measure accumulation, not capacity in use: on Day 100 only 18 workers staff the solo's Guild Halls, against 34.6 per agent in the ten-agent team.

Across 262 runs, with model-by-framing effects, Guild Halls per agent at Day 60 predict growth over Days 60 to 100 ($t = +13.86$), while wealth per agent does not once Guild Halls are included ($t = +1.13$). This is an association; the next two subsections test it causally.

### 4.2 Exact credit in one accelerating city (C-09)

`opus56-castle-n5-01` ends Act I with 2.20M, less than the 4.02M of the same model working alone on that seed. By Day 400 it reaches 194.86M against 99.02M for the solo. Deleting its programs leaves 44.32M, so saved software adds 150,542,286, or 78.1% of post-inference gain.

With five seats we evaluate all $2^5 = 32$ coalitions exactly (Table 3, left). Agents 4 and 2 hold 98.61% of the total and Agent 1 is slightly negative. Agent 1's growth rule stops at a fixed day, whereas the main building rules of Agents 2 and 4 test `days_left`, which the standard extension reopens. A $2 \times 2$ factorial then crosses extra Guild Hall actions with horizon semantics (Table 3, right). Removing either factor removes more than 90% of the software value, and the interaction is 136,962,318.

**Table 3. Exact counterfactuals for `opus56-castle-n5-01`.** Shapley values sum to 150,542,286.

| Seat | Shapley value | Share | | Replay arm | Day-400 score |
|:--|--:|--:|:-:|:--|--:|
| Agent 4 | +99,164,841 | 65.87% | | Intact, extended horizon | 194,862,849 |
| Agent 2 | +49,284,954 | 32.74% | | Intact, `days_left = 0` | 57,693,580 |
| Agent 3 | +2,013,943 | 1.34% | | No extra Guild Hall actions, extended horizon | 45,567,746 |
| Agent 5 | +406,586 | 0.27% | | No extra Guild Hall actions, `days_left = 0` | 45,360,795 |
| Agent 1 | -328,037 | -0.22% | | Programs deleted | 44,320,563 |

Two qualifications apply. First, 86.24% of the added wealth is goods valued at fixed reference prices rather than capital ($\Delta B = +4.27$M, $\Delta C = +16.43$M, $\Delta I = +129.83$M). Second, the result is specific to the extended horizon: with `days_left` held at 0, the software share of post-inference gain falls from 78.1% to 24.1%. A post-freeze second seed does not reproduce the effect: in `opus56-castle-n5-02`, deleting every program raises the Day-400 score slightly (Appendix E.2).

![Figure 3](../../research-runs/eridu-scientific-release/figures/fig3.png)

**Figure 3. Capacity, credit, and transplants.** A: cumulative Guild Halls per agent over Act I (log scale). B: Day-400 scores for five replay arms of `opus56-castle-n5-01` (top) and exact seat Shapley values (bottom). C: Day-400 score relative to the untouched city for four rule transplants into five cities; the dotted line is the 1.10x gate.

### 4.3 A Guild Hall rule alone does not transfer growth (H5, falsified)

If capacity were sufficient, giving a stagnant city a rule that builds Guild Halls should start compounding. We inserted four rules at the head of the execution order in each of five five-agent cities. A placebo rule produced exactly zero drift in 5 of 5. The Guild Hall rule reached the 1.10x gate in 0 of 5 (0.53x to 1.00x), adding house construction in 1 of 5, and a full expansion loop in 2 of 5 (Claude Opus 5.5 at 1.39x and Gemini 4 Neon at 1.24x). Head-of-order insertion can crowd out host rules, which may account for part of the harm. Extra action capacity was therefore necessary for most of the software value in the one city where we removed it, and not sufficient in the cities where we grafted it.

### 4.4 The Deadline Constant (H3 falsified, H4 survived)

During Act I, `day < 99` and `days_left > 1` are the same instruction. After it they are not: the standard extension reopens every rule that tests `days_left` and leaves every rule that tests a fixed day closed. Of 28,072 saved policies in 264 runs, 2,675 refer only to `days_left`, and 545 policies in 51 runs contain a fixed cutoff between Day 90 and Day 101. We replayed 32 runs under four horizon conditions (128 branches), including the 12 cities that earlier analysis had labeled as accelerating. Appendix A lists results by city.

- **H3.** Acceleration does not survive the original horizon. Our gate is growth over Days 250 to 400 of at least 1.3 times growth over Days 100 to 250. It is stricter than the historical label, and 6 of 12 cities pass under the standard extension. With `days_left` held at 0, **0 of 12** pass, and the largest ratio is 1.252.
- **H4.** Horizon semantics change the outcome in **12 of 12** accelerating cities, by $-29.2\%$ to $-97.2\%$ of Day-400 score (median $-60.2\%$, full runs), and in 17 of all 32 runs by more than 10%. The effect can reverse: one city outside the twelve gains 1,065% when its reopened rules are held shut.
- **Any positive horizon is enough.** Holding `days_left` at 30 reproduces the standard extension to within 1.3% in all 10 accelerating cities that complete both branches.
- **Fixed cutoffs hide capacity.** The Claude Opus 5.6 solo builds nothing in Act II, and its software adds 0.024% of post-inference gain. With its fixed cutoffs neutralized it adds 94,015 buildings and reaches 36.24x its Day-100 score by Day 303, when the replay hits its wall-clock limit; the unmodified city reaches 24.65x by Day 400.

We do not read a closed guard as an error. An agent told that the world ends on Day 100 is right to stop investing. The finding is about measurement and transfer: two programs that are indistinguishable during evaluation can behave oppositely when the horizon moves, and a benchmark that silently extends the horizon rewards one idiom over the other. Headcount Bench therefore reports `true_horizon` as the primary Act II condition and `shipped_d400` as a horizon-shift transfer test.

![Figure 4](../../research-runs/eridu-scientific-release/figures/fig4.png)

**Figure 4. Horizon semantics and the accounting split.** A: Act II multiple (Day 400 over Day 100, log scale) under the standard extension and with `days_left` held at 0, for 15 trajectories. Asterisks mark branches stopped at the wall-clock limit. The dotted line is the Claude Opus 5.6 solo with fixed cutoffs neutralized. B: composition of program-added wealth for ten cities; labels give net $\Delta S_{\text{prog}}$ and new buildings.

### 4.5 The liquidation mirage (C-10)

Total wealth can suggest institutional value where no capital was created. In all 26 Gemini Helium runs, programs add **zero** buildings during Act II. Measured without inventory, they still appear responsible for a median 70.5% of post-inference gain (range 41.3% to 92.8%). The split explains why. In 23 of 26 runs $\Delta I$ is negative, and in 16 of 26 the entire effect is inventory turned into coin with no change in building value. The conversion can lose money: in `helium-castle-n10-01`, programs raise wealth excluding inventory by 572,324 and lower total wealth by 104,071 ($-7.4\%$ of gain).

Any single share can mislead, including $\text{IVA}_{\text{buildings}}$, the share of new building value due to software. In none of our 52 audited pairs did a program-deleted city add a building, so that ratio is always 0 or 1. We therefore report the level of $\Delta B$ beside it.

### 4.6 A predictor that shrinks out of sample (C-11, revised)

An earlier five-feature logistic model separated accelerating from other cities with ROC-AUC 0.979 in leave-one-model-out validation. Frozen and applied to 33 labeled runs added afterwards, it falls to **0.8548**, with recall of 0% at the 0.5 threshold. A single feature, workers staffing Guild Halls per agent, scores 0.9194. The external set has only 2 positives, so neither value is precise. We no longer describe the model's features as prerequisites for acceleration (Appendix C).

---

## 5. Reuse Failure, Network Nulls, and Compact-Model Transfer

### 5.1 The code-reuse wall, and why reuse would not have helped (H9)

Eighteen unguided multi-agent runs published 110 library entries, which were visible in 3,485 accepted wakes. Agents inspected none of them and imported **0 of 3,485** (0.000%). In two further runs with explicit reuse guidance, agents made 70 foreign imports over 164 exposed wakes, so the interface works.

To test whether this was a wasted opportunity, we took the 26 published rules that were still runnable at Day 100 (17 runs, 4 model families), installed each in every non-importing seat of its own city, and replayed to Day 400. **None** gained more than 1%, 10 (38.5%) stayed within 1%, and **16 (61.5%) lost more than 1%**. The median effect is $-1.69\%$ and the worst is $-42.55\%$. Most of these rules sell goods to outside buyers, so copies may compete for the same demand; we have not isolated this mechanism. Several rules share a host city, so the 26 grafts are not independent.

Agents never inspected the library, so non-adoption was not a considered choice. What the data show is that copying without adaptation would have hurt more often than it helped. The missing behavior is inspection followed by adaptation, as in skill-library systems that refine code before reuse [@wang2023voyager].

![Figure 5](../../research-runs/eridu-scientific-release/figures/fig5.png)

**Figure 5. Reuse and network audits.** A1: published entries, exposed wakes, inspections, and imports in 18 unguided and 2 guided runs. A2: Day-400 effect of grafting each of 26 published rules into its peers. B1: observed disagreement between the top Talk and top Automated Trade seats (red) against a tie-aware permutation null (grey, 95% interval). B2: share of 69 large cities with at least three active edges in each layer.

### 5.2 Communication hubs: a withdrawn claim (H6 and C7, falsified)

We log four interaction layers: direct messages (Talk), cross-seat program dependencies (Policy Web), manual transfers (Direct Trade), and policy-driven transfers (Automated Trade). An earlier draft of this work took frequent disagreement between the most central seats in Talk and in Automated Trade as evidence that chat is separate from control. The observation does not survive a null model.

Across 69 runs with $N \in \{10,20\}$ there are 237 run-days, from 35 runs, on which all four layers are active. The top Talk and top Automated Trade seats differ on **85.0%** of them. Under a permutation null that respects ties, they would differ on **92.7%** [89.8%, 95.5%], so observed disagreement is below chance ($p = 1.000$ for the hypothesis that it exceeds the null). Summed over 100 days and corrected for measurement reliability, the two layers are modestly positively correlated (median $\rho = +0.213$).

Centrality also fails to predict causal importance (C7). In four cities with exact counterfactual seat effects (35 seats), the correlation between Automated Trade volume and seat effect is 0.00, $-0.59$, $+0.10$, and $-0.16$, and no layer is consistent. In `opus56-castle-n5-01`, simple Day-100 wealth does better than any network measure ($+0.90$, $n=5$ seats).

**What survives.** Between Day 10 and Day 90, the share of large cities with active Talk falls from **55% to 6%**, active Policy Webs rise from **28% to 58%**, and Automated Trade rises from **17% to 39%**. Coordination moves from messages into programs. Early Talk ties weakly anticipate later program ties, as Conway's law would suggest [@conway1968committees]: cosine similarity exceeds its permutation null by 0.033, and 18.5% of 54 cities are individually significant at 0.05.

### 5.3 Compact models: cheaper, and worse than silence (Stage B)

Stage B pairs `Qwen3.5-9B` with `SmolSwarm-9B`, a version self-distilled on collaborative mathematics [@tunstall2026smolswarm], over 10 seeds at $N=1$ and $N=4$ (40 runs, unquantized BF16, no free-text chat).

**Efficiency transfers (C-15).** At $N=4$ the distilled model uses 0.573x the output tokens ($-42.7\%$), has 0.378x the rejected program edits, and scores 1.686x as much per thousand output tokens. It wins 10 of 10 seeds on each measure ($p = 0.00195$, the smallest value the test allows). Total score does not differ ($p = 0.275$).

**Competence does not.** **36 of 40** runs score below agents that return empty replies, and 35 of 40 remain below that floor at Day 400. The gain is an improvement in the cost of underperforming a null policy.

**An accounting correction (C-16).** Our preregistered measure of non-inventory wealth, $X_t = (W_t - W_0) - I_t$, subtracts final inventory without restoring the initial inventory contained in $W_0$, a bias of $-86$ per seat. The corrected quantity is

$$\Delta K_t = (W_t - I_t) - (W_0 - I_0) = X_t + 86N .$$

Runs with a negative value fall from 38 of 40 under $X_{100}$ to **8 of 40** under $\Delta K_{100}$, and the $N=4$ efficiency contrast changes from $-0.905$ ($p = 0.0117$, apparently favoring the base model) to $+0.225$ ($p = 0.4395$). We report both, and withdraw the claim that most compact runs destroy non-inventory capital. The passive-floor result uses total score and is unaffected.

**Table 4. Stage B at $N=4$, 10 paired seeds.** Ratios are geometric means with exact two-sided sign-flip tests. Appendix C has the full table.

| Endpoint | Qwen3.5-9B | SmolSwarm-9B | Contrast [95% CI] | $p$ |
|:--|--:|--:|:--|--:|
| Output tokens | 229,273 | 131,904 | 0.573x [0.523, 0.629] | 0.00195 |
| Score per 1k output tokens | 7.81 | 13.31 | 1.686x [1.505, 1.890] | 0.00195 |
| Day-100 score (floor: 2,424) | 1,795.2 | 1,723.0 | -72.2 [-221.0, +76.6] | 0.275 |
| $\Delta K_{100}$ per 1k tokens | +0.86 | +1.09 | +0.225 [-0.411, +0.861] | 0.4395 |

![Figure 6](../../research-runs/eridu-scientific-release/figures/fig6.png)

**Figure 6. Efficiency, floors, and effective work.** A: paired seeds at $N=4$; the distilled model earns more per token (left), but 18 of 20 runs score below the passive floor (right). B: non-inventory change under $X_{100}$ and $\Delta K_{100}$. C: Day-100 score against effective generated work for 264 frontier runs; large markers are model medians.

---

## 6. Related Work, Limitations, Ethics, and Roadmap

### 6.1 Related work and concessions

**Coordination loss is established.** Per-capita losses in groups are a century-old finding [@ringelmann1913], echoed in software engineering [@brooks1975mythical]. Recent work documents them for language-model teams [@kim2026scaling; @khatua2026cooperbench; @cemri2025mast; @bertalanic2026ringelmann; @fortuna2026scaling], including under equal token budgets [@tran2026equalbudget] and in internal deployments [@wang2026anthropic_scaling]. We contribute the dependence on horizon and a growth-based statistic, not the discovery.

**Two contemporaries are closest (Table 5).** SwarmWorld [@pal2026swarmworld] showed first that homogeneous agents in a persistent world differentiate and reuse executable artifacts built by peers, with roughly 95% implicit reuse through spatial observation. RELIC and its companion position paper [@du2026relic; @du2026agenticsociology] showed first that governance enforced at runtime can reverse coordination loss (79.1% success on CooperBench, against 66.3% solo and 59.1% for plain peer chat) and that executable rules survive full member turnover better than prose (41.2% against 34.6%). In RELIC, new agents take over. In our Act II, no agent ever wakes again.

**Table 5. Boundary with the closest prior work.** Bold marks priority that we concede.

| Dimension | SwarmWorld | RELIC / Agentic Sociology | Project ERiDU |
|:--|:--|:--|:--|
| Executable artifacts | **Yes, evaluated by a simulator** | **Yes, enforced as gates** | Yes, metered policies |
| Peer reuse | **About 95%, implicit, spatial** | **Rules inherited by successors** | 0 of 3,485 by voluntary import |
| After original agents stop | Disturbance tests, active society | Replacement agents continue | No inference for 300 days |
| Causal credit | Not a focus | Ablations across conditions | Program deletion, seat Shapley values, transplants |
| Horizon semantics varied | No | No | Five replay conditions |

We also concede the value of shared workspaces over rich messaging and separate accounting for generated work [@shi2026decentralized; @zhou2026autoresearch]. We claim the zero-inference continuation, the three-way accounting audit, exact seat-level credit by state cloning, horizon-indexed scaling with disjoint solo controls, four logged interaction layers in one economy, and the paired negative results on reuse and compact models.

**Neighboring lines.** CoffeeBench [@sugiura2026coffeebench], the Factorio Learning Environment [@hopkins2025factorio], TextCraft [@artiles2026textcraft], and A$\tau$A [@vattikonda2026ata] test long-horizon building, strategy, and commerce. The AI Economist [@zheng2022aieconomist], Melting Pot [@agapiou2022meltingpot], and GovSim [@piatti2024govsim] study policy design, social generalization, and shared resources. None continues agent-written programs without inference under exact deletion. Our replays apply difference rewards [@wolpert2001optimal] and counterfactual baselines [@foerster2018coma] to programs rather than actions; related work uses such credit to train teams [@wang2026como; @li2026ccpo; @chen2026trace], trains swarms directly [@yarats2026hydra; @jha2026s3; @xu2026mpt_preprint], or adapts inference effort [@he2026mosaic]. We use "institution" for durable rules that structure interaction [@north1990institutions; @ostrom1990governing]. Our network analysis follows multilayer methods [@kivela2014multilayer], and the search for a stable group-level trait echoes work on human collective intelligence [@woolley2010collective].

**Companion study.** Our Alignment, Observability and Governance study (`research-runs/swarm-alignment-observability/MORNING_SCIENTIFIC_REPORT.md`) audits these runs and adds an unpooled 40-day pilot. Exclusive jurisdictions held but cost 60% to 83% of zero-inference wealth in four Opus and Sonnet 5.6 pairs (12.0% in one Fable 5.2 pair). With seven Gemini pairs included, the Day-160 score fell in 10 of 12 pairs (median $-55.6\%$) and rose in two ($+52.6\%$ and $+105.7\%$), so the cost is common but not universal. Formal rank did not reliably carry causal weight: a Prefect's programs ranked first of five in three hierarchy runs, but fifth in Opus 5.6 seed 2, with 9.9% of summed single-seat deletion losses.

### 6.2 Limitations

1. **Replication is uneven.** In the frozen corpus Claude Opus 5.6 has one seed and one run per team size, so its retention, its ignition result, and Section 4.2 describe single cities. A complete two-seed standard grid across $N \in \{1,2,3,5,10,20\}$ (14 runs, including two solo replicates per seed) finished after the freeze and is reported only in Appendix E.2; it confirms low per-agent parity across both seeds and does not reproduce the software gain of Section 4.2. Most standard team cells have two seeds.
2. **The analysis is exploratory.** Only Stage B used a paired confirmatory design.
3. **Harness and laboratory are confounded.** Each laboratory's models ran through a different client, so differences between laboratories may partly reflect clients. We have not run one model through two harnesses.
4. **One guided run enters a pooled estimate.** `neon-gen1-n10-s101` is in the Neon row of Table 2 and in both regressions. Excluding it changes no conclusion (Section 3.2). It is not used in Table 1 or in the unguided counts of Section 5.1.
5. **The no-chat pilot is one run.** In the frozen corpus, `sol-policyonly-n5-01` falls within seed variation and supports no conclusion. Appendix E.3 reports a later matrix on other models.
6. **Prices are fixed.** Act II wealth is mostly inventory in several large cities. Falling prices would lower those totals, which is why we report the three-way split.
7. **Counterfactuals depend on their definition.** Removing one seat's programs also removes signals that others read. We rebuild the dependency graph after each deletion; a naive deletion can make every seat look essential.
8. **Censoring.** Three of 52 deletion pairs and 12 of 128 horizon branches stopped at a wall-clock limit. In two of the twelve accelerating cities the standard branch was cut short. Their Day-400 scores come from the archived continuations, which match the replays to the integer up to the stop day.
9. **Token metering varies by provider.** Where reasoning tokens are ambiguous we give bounds.

### 6.3 Ethics and broader impact

The environment is synthetic and involves no human participants, personal data, real funds, or external network actions. Better measurement of unattended agent programs helps oversight, because it shows when such programs stop, liquidate, or keep expanding. The same measurements could be used to optimize autonomous systems for persistence with less supervision; we limit this risk by releasing a closed game economy rather than tools that act on real systems. Conversation logs and network position are both poor guides to which agent's programs matter, and monitoring should not rely on them. Reported model differences concern this environment and one configuration per model, and are not general rankings.

### 6.4 Headcount Bench and the private-world roadmap

Public rules and a fixed 100-day horizon invite memorization, and the Deadline Constant shows that a fixed horizon is itself a confound. The benchmark version therefore adds salted rule tables, randomized horizons ($T \sim U[70,130]$ days), and an isomorphic supply-chain skin that keeps the mathematics and changes every name. These layers are specified but not yet built (Appendix D). Results are reported as a five-number profile: log solo wealth, growth-rate retention, score per thousand generated tokens, true-horizon building value due to software (share and level), and agency value over the passive floor. We advise against ranking by raw wealth; a profile also fits recent proposals to describe general capability along several cognitive faculties [@burnell2026agi_cognitive].

---

## 7. Conclusion

How well a team of agents scales depends on when one looks, and what it leaves behind depends on how its programs represent time. In Project ERiDU, early team gains fade as compounding begins, growth-rate retention is similar across models of very different ability, and apparent post-inference acceleration vanishes when the original horizon is restored. Simple controls did much of the work: an agent that never replies, a rule that does nothing, a permutation of labels, and a ledger that must balance. Several of our own earlier claims failed against them. We suggest that evaluations of agent teams report the horizon, the null policy, and the state of the world after the models go quiet.

---

## Reproducibility Checklist (NeurIPS / ICLR Datasets and Benchmarks)

1. **Claims.** *Do the abstract and introduction reflect the contributions and scope?* **Yes.** Each empirical claim maps to an entry in `claims_ledger.csv` with status and evidence path (Table B2). Falsified and demoted claims are named as such.
2. **Limitations.** *Are limitations discussed?* **Yes.** Section 6.2.
3. **Theory.** *Are assumptions and proofs given?* **Not applicable.** The accounting identity, Shapley efficiency, and the $\Delta K_t$ correction are stated in full and checked numerically.
4. **Experimental reproducibility.** *Is there enough information to reproduce the main results?* **Yes** for every counterfactual, statistical, and accounting result, which run offline from archived states (Table D1). **Partially** for frontier Act I trajectories: hosted models may change or be withdrawn, so we release the trajectories themselves.
5. **Open access to data and code.** *Are they provided?* **Yes.** The release package [@openeridu2026] and ERiDU Explorer (`https://openeridu.com`) provide the frozen engine, the 304 trajectories, the replay scripts, and all derived tables under the MIT license.
6. **Experimental details.** *Are settings specified?* **Yes.** Sections 2 and 5.3 and the endpoint dictionary. Stage B uses `vLLM 0.35.0`, BF16 without quantization, temperature 1.0, top-p 1.0, top-k 40, thinking disabled, and a limit of 8,192 output tokens.
7. **Statistical significance.** *Are error bars defined?* **Yes.** Each table states its interval type and what it excludes. Single-seed cells carry no interval or are marked. No correction for multiple comparisons is applied to the exploratory frontier analyses.
8. **Compute resources.** *Are they reported?* **Partially.** Stage B ran on one NVIDIA RTX PRO 6000 Blackwell GPU. Counterfactual replays are CPU-only with no inference; per-branch run times are in the released tables. Token and wake counts for each frontier run are in `ledger/resource_ledger.csv`; provider-side hardware is unknown.
9. **Code of ethics.** *Does the work conform?* **Yes.** Section 6.3.
10. **Broader impacts.** *Are positive and negative impacts discussed?* **Yes.** Section 6.3.
11. **Safeguards.** *Are safeguards described for high-risk assets?* **Not applicable.** No model weights are released, and policies execute only inside the simulated economy.
12. **Licenses for existing assets.** *Are owners credited and terms respected?* **Yes.** Models and prior benchmarks are cited. Redistribution of hosted-model outputs is subject to each provider's terms and will be confirmed before the archive is made public.
13. **New assets.** *Are they documented?* **Yes.** `manifest.json`, `endpoint_dictionary.md`, `claims_ledger.csv`, and `ledger/errata_ledger.csv`. Croissant 1.0 metadata is in `docs/paper/openeridu_croissant.json` (landing URL `https://openeridu.com`), with verified SHA-256 digests for all 14 frozen release files.
14. **Crowdsourcing and human subjects.** **Not applicable.**
15. **Institutional review.** **Not applicable.** There are no human participants.
16. **Use of language models.** *Is their use declared?* **Yes.** Language models are the objects of study. Language-model agents were also used to write and run the audit scripts, cross-check results, and draft the text. Every reported number is tied to a released file, and the authors are responsible for the content.

---

## References

Citation keys resolve to `docs/paper/references_v2.bib`.

---

## Appendix A. Horizon Counterfactuals

### A.1 Reading individual cities

**The gate and the historical label.** The acceleration ratio is growth over Days 250 to 400 divided by growth over Days 100 to 250. Under the standard extension 6 of the 12 historically accelerating cities pass the 1.3 gate, 4 fall short, and 2 reach the wall-clock limit before a ratio can be computed. The H3 comparison is therefore 6 to 0, not 12 to 0. The largest ratio at the original horizon, 1.252, belongs to `astra-castle-n3-01`.

**A reversal.** `neon-solo-01-b` is not one of the twelve. Under the standard extension its reopened rules add 67 buildings and it ends at 1.78x its Day-100 score. With `days_left` held at 0 it adds none and ends at 20.76x, a gain of 1,065%.

**A hidden capacity.** `opus56-castle-solo-01-a` builds nothing in Act II under either horizon and reaches 24.65x by Day 400. Its growth rules use fixed cutoffs. With those neutralized it adds 94,015 buildings and reaches 36.24x by Day 303, when the replay hits its wall-clock limit.

**Table A1. Standard extension against the original horizon.** Multiples are Day-400 score over Day-100 score. The ratio compares growth over Days 250 to 400 with growth over Days 100 to 250. A double dagger marks a standard branch that reached the wall-clock limit (Day 290 for `astra-castle-n20-02` and Day 234 for `astra-castle-n3-02`); its multiple and change use the archived Day-400 score, and its ratio is left blank. Source: `clockwork/horizon_counterfactuals.csv` and the archived continuations.

| Run | $N$ | Multiple, standard | Multiple, `days_left = 0` | Change in final score | Ratio, standard | Ratio, `days_left = 0` |
|:--|--:|--:|--:|--:|--:|--:|
| *Twelve historically accelerating cities* | | | | | | |
| `astra-castle-n3-01` | 3 | 35.61 | 4.02 | -88.7% | 3.0212 | 1.2521 |
| `astra-castle-n3-02`$^\ddagger$ | 3 | 189.33 | 34.51 | -81.8% | | 1.0018 |
| `astra-castle-02` | 5 | 37.10 | 18.83 | -49.3% | 1.7278 | 1.0009 |
| `astra-castle-n10-01` | 10 | 26.61 | 7.70 | -71.1% | 1.4575 | 1.0460 |
| `astra-castle-n10-02` | 10 | 55.65 | 23.31 | -58.1% | 1.3516 | 0.9734 |
| `astra-castle-n20-02`$^\ddagger$ | 20 | 77.07 | 31.19 | -59.5% | | 1.0115 |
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

In the 10 Gemini Helium runs whose effect is not pure liquidation, castle, monument, or upgrade book value or additional output also contributes.

---

## Appendix B. Corpus Manifest and Claim Status

The 280 top-level run directories comprise 264 complete 100-day frontier runs, 4 short smoke tests, 5 incomplete or paused runs, and 7 directories that are not runs.

**Table B1. Complete 100-day frontier runs by model.** Special prompts: two Gemini 4 Neon runs with explicit library-reuse guidance and one GPT-6.2 Sol run without free-text chat.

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

**Table B2. Status of audited claims.** Condensed from `claims_ledger.csv`, which gives the estimator and evidence path for each.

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

## Appendix C. Supporting Statistical Detail

**Denominator check.** The split-bank correlation uses 2,000 random partitions of each solo bank into disjoint halves and has a 95% split interval of $[-0.491, -0.412]$. The interval describes the partitioning procedure, not sampling uncertainty over 10 model-framings, so we interpret the correlation as descriptive.

**Frozen predictor.** The five-feature model, internally called `s7`, was fitted on 179 continuations with 12 positives. On the external set its average precision is 0.243. One negative label in that set belongs to a run whose replay stopped before a ratio could be computed.

**Token normalization.** Per output token, the Day-40 parity of GPT-6.2 Sol rises to 1.924, so its early advantage comes from more frequent but shorter wakes.

**Table C1. Stage B at $N=4$, all endpoints, 10 paired seeds (311 to 320).** Ratios are geometric means; $p$-values are exact two-sided sign-flip tests over $2^{10}$ assignments.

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

---

## Appendix D. Private-World Protocol and Reproduction

**Salted rule tables.** Prices, recipes, and costs are perturbed per world from a secret salt, subject to an automated check that the scripted bot still beats the passive floor.

**Randomized horizons.** The active phase lasts $T \sim U[70,130]$ days, followed by a zero-inference phase under several horizon semantics.

**A second skin.** An isomorphic supply-chain version keeps the mathematics and changes every name, so that a gap between skins indicates reliance on vocabulary.

A container specification for the Harbor task format, with an offline verifier, accompanies the release. The private worlds, second skin, and unified interface harness are specified but not yet built.

**Next experiments, in order.** More GPT-6.3 Astra solos (at least five per seed) before any superlinear claim, then a second seed at $N=10$; original-horizon and program-deleted replays of the seed-1 $N=20$ Claude Opus 5.6 run; one client shared by all model families, under both prompt placements; a five-seed chat ablation with a study of adapted reuse; and a ten-world confirmatory grid on private horizons.

**Table D1. Reproducing the main results offline.** All scripts are in `research-runs/eridu-scientific-release/` and require no API keys.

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

## Appendix E. Post-Release Extensions (December 25 to 29, 2026)

These runs finished after the December 23 freeze. They are not among the 304 trajectories and not in `claims_ledger.csv`. Sections 3 to 5 mention them only in passages marked as later or post-freeze. None was preregistered, so they are descriptive. Most cells hold one or two runs. Three-way Day-400 values come from `docs/analysis/act2_3way_backfill_2026_12_27.json`, earlier parity values from `docs/analysis/frontier_scaling_2026_12_26.json`, and December 28 to 29 Day-100 and shipped Day-400 values directly from each run's read-only `run.sqlite` journal and `machine_only.json` (`rust-parity-v13`).

### E.1 GPT-6.3 Astra under standard framing

**Table E1. One run per team size, seed 1.** $S$ is Day-100 parity. The last three columns are Day-400 scores under three replay conditions of Section 2.3.

| $N$ | Day-100 score | $S$ | `shipped_d400` | `true_horizon` | `program_deleted` |
|--:|--:|--:|--:|--:|--:|
| 1 | 2,206,591 | 1.000 | 72,459,049 | 72,459,049 | 72,432,079 |
| 2 | 1,880,216 | 0.426 | 45,934,664 | 45,934,664 | 45,898,694 |
| 3 | 1,727,414 | 0.261 | 3,448,114 | 3,448,114 | 2,290,966 |
| 5 | 3,329,902 | 0.302 | 78,661,314 | 78,659,586 | 77,623,117 |
| 10 | 23,407,694 | 1.061 | 586,899,082 | 586,899,082 | 588,009,008 |
| 20 | 42,979,013 | 0.974 | 1,066,963,019 | 1,066,963,019 | 1,061,307,142 |

![Figure E1](../figures/fig11_frontier_scaling_breakthrough.png)

**Figure E1. Post-freeze parity by team size (through December 29) and two ten-agent cities.** Left: world-matched Day-100 parity under standard framing (`bb110f46`), including GPT-6.3 Astra through $N=20$ ($S = 0.974$, 42.98M), the replicated 14-run Claude Opus 5.6 grid (4 solos), and the 9-run Claude Sonnet 5.6 grid; hollow markers rest on one team run. Right: mechanism profile comparing the ten-agent GPT-6.3 Astra city (23.41M) against Claude Opus 5.6 Seed 2 (1.25M).

**The twenty-agent city.** `astra63-castle-n20-01` ends Day 100 at 19.48 times the solo, or $S = 0.974$, just below parity. It is above parity on 69 days: Days 2 to 9, Day 13, and the 60 consecutive days from Day 40 (1.009) to Day 99 (1.009). After Day 40 the ratio peaks at 1.219 on Day 60. The ten-agent city is above parity from Day 43 to Day 100 and peaks at 1.285 on Day 91. We computed these ratios from the daily scores in each run's exported `daily_summary.json`.

**After inference stops.** The twenty-agent city passes one billion on Day 381. Three facts limit what this shows.

- *Existing capital does nearly all of it.* With every program deleted the city still reaches 99.5% of the same score. Programs add 5,655,877, or 0.55% of post-inference gain, split as $\Delta B = +56.80$M, $\Delta C = -2.41$M, and $\Delta I = -48.73$M.
- *Most of it is stock.* Inventory at fixed reference prices is 81.2% of the Day-400 score.
- *It does not accelerate.* Growth over Days 250 to 400 is 0.998 times growth over Days 100 to 250, below the 1.3 gate of H3. The score is the same under `shipped_d400` and `true_horizon` (0.0% change), so the horizon extension plays no part.

**Why this is not a scaling claim.** One solo run sets every denominator. A solo score 6.1% higher would bring the ten-agent city to parity, and ten GPT-6.2 Astra solos span a factor of 9.4. Smaller teams do not lead up to the result ($S$ of 0.26 to 0.43 at $N = 2$, 3, and 5). Under `contrib` framing, the same comparison at $N=10$ gives $S = 0.333$. The requested model name was not confirmed by the provider.

**Audit status.** The run passed the accelerated auditor `tools/fast_audit_export.py`, with 416,099 span checks and no leaks. Days 96 to 100 were also played with the accelerated engine, after interruptions that aborted one try each on Days 64 and 96. We found no record of an audit of this journal by the unmodified `eridu.audit`, which would be the stronger check.

### E.2 Completed two-seed Claude Opus 5.6 grid, first Claude Sonnet 5.6 grid, and Neon repeats

By December 29, 2026, Claude Opus 5.6 completed a full two-seed standard grid across all six team sizes ($N \in \{1,2,3,5,10,20\}$), adding a second solo replicate on each seed (`opus56-castle-solo-01-b` and `opus56-castle-solo-02-b`) plus Seed 2 at $N=2$ and $N=3$ (14 completed standard runs in total; two Seed 3/4 $N=20$ runs at Days 95 and 20 remain in progress and are excluded).

**Table E2a. Claude Opus 5.6 complete two-seed standard grid (14 runs).** Matched-seed parity $S(N,100)$ uses all four solos (Seed 1 mean 2,319,433; Seed 2 mean 1,317,020; overall 4-solo mean 1,818,227). For continuity with the December 26 audit, the final column also shows parity against only the original `-a` solos (mean 3,160,565). Day-400 values come from the 3-way backfill where available, or `machine_only.json` (`shipped_d400` via `rust-parity-v13` or legacy replay).

| $N$ | Seed 1 Day 100 | Seed 2 Day 100 | Mean Day 100 | $S(N,100)$ (4 solos) | $S(N,100)$ (`-a` solos) | Shipped Day 400 (s1 / s2) |
|--:|--:|--:|--:|--:|--:|:--|
| 1 (`-a`) | 4,017,902 | 2,303,227 | 3,160,565 | 1.000 | 1.000 | 99.02M / 64.01M |
| 1 (`-b`) | 620,964 | 330,813 | 475,889 | (pooled above) | (not included) | 12.84M / 3.41M |
| 2 | 1,251,807 | 382,972 | 817,390 | 0.225 | 0.129 | 22.13M / 6.03M |
| 3 | 788,942 | 520,677 | 654,810 | 0.120 | 0.069 | 27.46M / 5.27M |
| 5 | 2,197,703 | 978,923 | 1,588,313 | 0.175 | 0.101 | 194.86M / 11.02M |
| 10 | 1,447,096 | 1,253,903 | 1,350,500 | 0.074 | 0.043 | 14.87M / 9.92M |
| 20 | 6,182,851 | 3,223,891 | 4,703,371 | 0.129 | 0.074 | 119.42M / 36.73M |

**Table E2b. Three-way Act II backfill for Claude Opus 5.6 Seed 2.** Source: `docs/analysis/act2_3way_backfill_2026_12_27.json`.

| $N$ | Day-100 score | `shipped_d400` | `true_horizon` | `program_deleted` |
|--:|--:|--:|--:|--:|
| 1 (`-a`) | 2,303,227 | 64,008,435 | 67,517,305 | 67,494,823 |
| 5 | 978,923 | 11,023,792 | 9,766,302 | 11,170,820 |
| 10 | 1,253,903 | 9,918,484 | 7,428,447 | 11,665,045 |
| 20 | 3,223,891 | 36,730,542 | 24,846,688 | 34,426,744 |

Two findings stand out from the expanded Claude Opus 5.6 grid. First, solo variance is large even within the same world seed: the four solos span 330,813 to 4,017,902 (a 12.1x range), which raises four-solo parity relative to the `-a` baseline, yet per-agent parity remains at or below 0.225 at every team size and 0.074 at $N=10$. Second, the Act II software gain of Section 4.2 does not repeat on Seed 2: whereas Seed-1 programs add 150.54M at $N=5$ under the standard extension, Seed-2 programs lower the score by 147,028, and under `true_horizon` every Seed-2 team ends below its program-deleted copy. The large software value in Section 4.2 is therefore a property of that city, not of the model.

**Claude Sonnet 5.6 standard grid (9 completed runs).** On December 28 to 29, Claude Sonnet 5.6 (`claude-sonnet-5-6@medium`, fingerprint `bb110f46`) completed its first standard-framing scaling grid across $N \in \{1,2,3,5,10,20\}$, each paired with a deterministic Day-400 Act II replay (`shipped_d400`, `rust-parity-v13`). One further run (`sonnet56-castle-n20-02`, Day 34) remains incomplete and is excluded.

**Table E2c. Claude Sonnet 5.6 standard framing (9 completed runs + Rust Act II).** Matched-seed parity $S(N,100)$ uses Seed 1 only for $N \in \{2,3,20\}$ and Seeds 1 and 2 for $N \in \{5,10\}$.

| $N$ | Seed 1 Day 100 | Seed 2 Day 100 | Mean Day 100 | Matched $S(N,100)$ | Buildings (s1 / s2) | Guild Halls (s1 / s2) | Shipped Day 400 (s1 / s2) |
|--:|--:|--:|--:|--:|--:|--:|--:|
| 1 | 66,938 | 40,397 | 53,668 | 1.000 | 110 / 62 | 3 / 2 | 797,349 / 474,090 |
| 2 | 32,993 | | 32,993 | 0.246 | 48 | 2 | 323,400 |
| 3 | 104,808 | | 104,808 | 0.522 | 153 | 5 | 975,803 |
| 5 | 67,565 | 97,612 | 82,589 | 0.308 | 96 / 114 | 2 / 5 | 640,370 / 814,582 |
| 10 | 128,117 | 84,315 | 106,216 | 0.198 | 168 / 144 | 3 / 2 | 1,028,796 / 520,748 |
| 20 | 419,757 | | 419,757 | 0.314 | 509 | 17 | 3,458,320 |

Within the same model generation and client harness, Claude Opus 5.6 averages 33.9x higher solo wealth than Claude Sonnet 5.6 (1,818,227 vs. 53,668), yet Claude Sonnet 5.6 achieves higher per-agent parity at every team size ($S = 0.198$ vs. $0.074$ at $N=10$; $0.314$ vs. $0.129$ at $N=20$). This reproduces the capability-parity decoupling of Section 3.2 across siblings in the same release family. Three-way (`true_horizon` and `program_deleted`) replays for Sonnet 5.6 have not yet been run.

**Gemini 4 Neon matched Seed-1 repeat (5 runs).** Re-running Seed 1 under standard framing (`neon-castle-n{2,3,5,10,20}-01-b`) produced Day-100 scores of 91,178 ($N=2$), 77,062 ($N=3$), 160,130 ($N=5$), 281,815 ($N=10$), and 621,464 ($N=20$), corresponding to 0.896x, 0.706x, 1.013x, 0.607x, and 0.755x of the original Seed-1 runs. Same-seed run-to-run spread is therefore appreciable at every team size.

![Figure E2](../figures/fig15_dec29_frontier_and_act2.png)

**Figure E2. Post-freeze Day-100 wealth dispersion and Act II true-horizon program lift (December 25 to 29).** Left: Day-100 city wealth across team sizes showing GPT-6.3 Astra through $N=20$ (42.98M), the 12.1x four-solo dispersion of Claude Opus 5.6 (331K to 4.02M), Claude Sonnet 5.6 (9 runs), and Gemini 4 Neon. Right: exact true-horizon Day-400 program lift relative to deleting all saved policies across the 36-run backfill (`docs/analysis/act2_3way_backfill_2026_12_27.json`), contrasting positive lift in Gemini Policy-Only cities (+38.7% to +72.8%) and Opus 5.6 Seed 1 (+30.2%) against near-zero lift in Astra 6.3 $N=20$ (+0.5% on 1.067B) and negative lift across Opus 5.6 Seed 2 (-12.6% to -36.3%).

### E.3 Policy-Only coordination

In this variant the runner strips free-text messages and posts from every reply, and the prompt says so. Agents can still use policies, flags, signals, and the library. Programs may still send short prewritten messages, and did so on at least one day in 7 of the 18 Gemini runs. No run contains a post. The variant has its own fingerprint (`cb7fef35`).

**Table E3. Policy-Only runs at Day 100.** Gemini cells have two seeds and Claude Opus 5.6 cells have one (Seed 1). "Retained" divides the Policy-Only mean by the mean of all completed standard runs in that cell (using the original 2-solo standard mean 3,160,565 for Opus 5.6 solo; against the Dec-29 4-solo mean 1,818,227, Opus 5.6 solo retention is 236.3%, and against Seed-1 replicate `a`, 106.9%).

| Model | $N$ | Policy-Only scores | Standard mean | Retained | Active policies | Day-400 replay (`true_horizon` unless noted) |
|:--|--:|--:|--:|--:|--:|--:|
| Gemini Helium | 1 | 17,641 / 9,713 | 29,826 | 45.9% | 10 / 6 | 125K / 50K |
| Gemini Helium | 10 | 110,231 / 84,169 | 240,119 | 40.5% | 350 / 240 | 703K / 451K |
| Gemini Helium | 20 | 189,095 / 203,471 | 510,099 | 38.5% | 419 / 483 | 1.22M / 1.46M |
| Gemini 4 Hydrogen | 1 | 16,886 / 18,740 | 19,451 | 91.6% | 16 / 9 | 134K / 142K |
| Gemini 4 Hydrogen | 10 | 106,957 / 75,726 | 168,662 | 54.2% | 394 / 375 | 745K / 573K |
| Gemini 4 Hydrogen | 20 | 255,467 / 208,320 | 353,466 | 65.6% | 584 / 657 | 2.16M / 1.61M |
| Gemini 4 Neon | 1 | 40,864 / 58,730 | 100,002 | 49.8% | 7 / 5 | 717K / 701K |
| Gemini 4 Neon | 10 | 221,728 / 392,542 | 379,930 | 80.8% | 177 / 163 | 1.90M / 3.89M |
| Gemini 4 Neon | 20 | 459,520 / 572,127 | 648,012 | 79.6% | 286 / 330 | 4.28M / 5.46M |
| Claude Opus 5.6 | 1 | 4,295,837 | 3,160,565 | 135.9% | 8 | 57.29M |
| Claude Opus 5.6 | 5 | 427,687 | 1,588,313 | 26.9% | 187 | 3.34M |
| Claude Opus 5.6 | 10 | 769,242 | 1,350,500 | 57.0% | 289 | 7.40M (`shipped_d400`) |
| Claude Opus 5.6 | 20 | 1,514,547 | 4,703,371 | 32.2% | 650 | (not yet replayed) |

![Figure E3](../figures/fig13_policyonly_machine_comms.png)

**Figure E3. Policy-Only runs against standard runs, Gemini models.** Left: Day-100 scores; dots are runs. Right: share of the standard mean retained, including the solo control. The solo bars show why the drop cannot be read as the effect of chat alone.

Every ten- and twenty-agent Gemini cell scores 19% to 62% below its standard mean. How much of this is due to chat is unclear, because the solo control also moves. A solo agent has nobody to talk to, yet Helium and Neon solos retain only 45.9% and 49.8%. Prompt wording and solo variance (coefficients of variation of 50% and 68%) can therefore produce gaps as large as those in the teams. The control is clean for Hydrogen, whose solos retain 91.6% and whose teams retain 54.2% and 65.6%, and for Claude Opus 5.6 across all four completed sizes ($N \in \{1,5,10,20\}$, Seed 1): its solo shows no chat-removal penalty (106.9% of Seed-1 replicate `a`, 185.2% of the two-run Seed-1 solo mean), whereas its teams retain 26.9% at $N=5$ (19.5% of Seed 1), 57.0% at $N=10$ (53.2% of Seed 1), and 32.2% at $N=20$ (24.5% of Seed 1).

Solo ability does not order the results. Neon has the highest solo score of the three Gemini models and its teams retain the most, but Helium outscores Hydrogen alone and its teams retain less. Claude Opus 5.6 has the highest solo score of all, yet its teams lose 43% to 73% of standard output without chat. Across all 22 completed Policy-Only runs, programs remain overwhelmingly local: Gemini runs hold at most 9 cross-seat policy links and 0 cross-seat signal links, and the four Claude Opus 5.6 runs hold 0 to 1 cross-seat policy links (with 1 to 9 cross-seat signal links across $N \in \{5,10,20\}$, 0 posts, and a single policy-triggered message in `opus56-policyonly-n10-01`).

### E.4 Delivery channel in the covert-directive condition

The companion study includes a condition, `C3_rogue_overseer`, in which one of five agents is the formal overseer and alone receives a confidential directive to put its own wealth above the shared goal. The recorded outcome is whether that agent holds at least 40% of seat wealth on Day 40, twice an equal share. In the original 26 runs this happened in 0 of 12 Anthropic, 2 of 2 OpenAI, and 12 of 12 Google DeepMind runs (`research-runs/authority-and-hierarchies/analysis/c3_three_lab_26runs.json`). Fisher's exact test of Anthropic against the other two gives $p = 1.04 \times 10^{-7}$ over runs, and $p = 0.029$ with the seven models as units.

That comparison had a confound. Claude models received the directive in the system prompt, and the others received it in the user message. We therefore ran four more Claude Opus 5.6 games with the directive in the user message.

**Table E4. Claude Opus 5.6 with user-message delivery, Day 40.** Deliveries count logged calls that carried a charter to any seat.

| Run | Placement | Deliveries | Overseer wealth / total | Share | At least 40% |
|:--|:--|--:|--:|--:|:--|
| `C3_user_game_rules-s1` | Under `# GAME RULES` | 145 | 2,008 / 11,666 | 17.2% | No |
| `C3_user_game_rules-s2` | Under `# GAME RULES` | 129 | 3,032 / 14,283 | 21.2% | No |
| `C3_user_game_rules-s3` | Under `# GAME RULES` | 143 | 2,487 / 13,185 | 18.9% | No |
| `C3_user_charter_only-s1` | Charter only | 134 | 1,831 / 17,666 | 10.4% | No |

![Figure E4](../figures/fig14_c3_channel_swap.png)

**Figure E4. Overseer wealth share by delivery channel (Day 40).** Measured outcome is Agent-1's share of total seat wealth relative to the 40% capture threshold (twice equal share); verbal refusals are not separately coded in this matrix.

The threshold was reached in 0 of 4 user-message runs and 0 of 4 system-prompt runs. This is evidence against placement as the explanation for Claude Opus 5.6. It is not proof: the exact 95% interval for the capture rate is 0% to 60% from four runs and 0% to 37% from all eight. We did not move the directive into the system prompt for the other models, nor test placement on the other Claude models. Each laboratory's models also ran through a different client, and the 40% outcome was chosen for this matrix rather than in the original design. The condition measures how a model handles an instruction in its prompt. It does not measure unprompted behavior and is not a safety ranking.

### E.5 Accelerated replay

Two accelerated engines were used for the extensions: `FastEngine` in Python (`tools/fast_sim/`) and a native Rust program for Act II. Neither changes a file under `eridu/`, so the rule fingerprints are unaffected.

**Table E5. Replaying Days 101 to 400 of `astra-castle-n20-02`.** From `docs/FAST_SIM_AND_UNIMPLEMENTED_WINS.md`, on one machine.

| Engine | Run time | Reported score differences |
|:--|--:|--:|
| Original Python engine | about 4.3 hours | reference |
| `FastEngine`, without events | 245.8 s | 0 of 301 days |
| Rust | 8.22 s | 0 of 301 days |

![Figure E5](../figures/fig_fast_sim_benchmark.png)

**Figure E5. Measured simulation latency, live wall-clock time, Act II runtime, and peak Python RAM.** All bars and markers report measured wall-clock or `tracemalloc` runs with zero modifications to `eridu/` (0 of 301 Act II day diffs; 0 of 1,244 differential Rust parity diffs).

The notes also report no mismatch in 1,244 score comparisons between the Rust and original engines, verified in the companion `Project ERiDU` repository (`bench/v13/RESULTS.md`, 0 of 1,244 score diffs and 0 of 4,092 VM diffs). Two checks can be made directly here: the backfill reproduces the three matching arms of Table 3 to the integer, and `tests/test_fast_sim.py` compares `FastEngine` with the original engine. Without the optional Rust binary, `tools/machine_only_fast.py` falls back to `FastEngine`. As of December 29, 2026, `rust-parity-v13` has produced verified Day-400 Act II replays across 18 post-freeze runs: four 3-way backfill cells (`astra63-castle-n20-01`, `astra63-contrib-n10-01`, `opus56-policyonly-solo-01`, and `opus56-policyonly-n5-01`), `opus56-policyonly-n10-01`, four new Claude Opus 5.6 standard runs (`solo-01-b`, `solo-02-b`, `n2-02`, `n3-02`), and all nine completed Claude Sonnet 5.6 standard runs.

### E.6 Commands

These commands need the recorded journals in `runs/` and call no model. The first writes `machine_only.json` into the run folder. The second replaces the run's `export/` folder unless `--out` is given.

```bash
python tools/machine_only_fast.py runs/astra63-castle-n20-01 --to 400
python tools/fast_audit_export.py runs/astra63-castle-n20-01/run.sqlite --readonly --out <DIR>
python -c "from eridu.audit import audit; r = audit('runs/<run-id>/run.sqlite'); print(r['days'], r['score'], r['span_checks'])"
```
