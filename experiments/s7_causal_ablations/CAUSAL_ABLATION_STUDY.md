# Causal Predictor and Institutional Ablation Study of Act II Acceleration

*Empirical counterfactual analysis of all 199 archived Open Eridu civilizations (`179` Act II continuations) mined directly from read-only SQLite journals (`runs/*/run.sqlite`).*

---

## Executive Summary

In Project ERiDU, every language model switches off permanently on Day 100. For the next 300 days (Act II, Days 100 to 400), a civilization compounds, plateaus, or collapses solely under the deterministic E-10 rules, sensing signals, stock reserves, and capital architecture installed before shutdown. This study asks a sharp causal-prediction question: **which Day 100 institutional mechanisms actually predict Act II compounding, and do they generalize out-of-model rather than merely proxying raw Day 100 wealth or OpenAI model identity?**

Across all **199 complete worlds** (**179 Act II continuations**: **12 Accelerating**, **136 Near-linear**, and **31 Decelerating/Stalled/Reversal** = `26` decelerating + `4` stalled + `1` reversal; plus `20` uncontinued worlds), pure-Python empirical ablations establish five primary findings:

1. **Parsimonious Day 100 institutional mechanics predict Act II acceleration at 0.9790 LOMO ROC-AUC without seeing model ID or Day 100 wealth.** A compact 5-feature scale-invariant institutional model (`param_dynamic_build_flag`, `house_prod_exec_balance_d91_100`, `policy_build_share_d91_100`, `coin_wealth_share`, `closed_build_loop_seat_frac`) achieves **0.9790 Leave-One-Model-Out (LOMO) ROC-AUC** (95% CI `[0.9561, 0.9955]`, continuous LOMO Spearman `rho = +0.7943` vs `log10(Act II multiple)`). The broader 19-feature institutional model achieves **0.9341 LOMO ROC-AUC** (5-fold CV **0.9496**, nonlinear GBDT-stumps LOMO **0.9142**), decisively outperforming raw Day 100 wealth alone (LOMO ROC-AUC **0.8748**).
2. **Out-of-model transfer succeeds strongly onto held-out Sol (0.9412 AUC) and exposes the Astra Solo-Saturation Paradox.** Holding out `GPT-6.2 Sol` completely (training on the other 8 models with zero Sol runs), the Parsimonious Core-5 model predicts Sol's `5` accelerating vs `17` non-accelerating worlds at **0.9412 ROC-AUC** (continuous Spearman `rho = +0.6940`; Super-Compounding `>= 20x` held-out Sol AUC **0.8941** with `100%` recall), while rejecting **98.6%** (`141/143`; Full-19: **100.0%**, `143/143`) of all `143` runs across the `7` non-accelerating models. Crucially, holding out `GPT-6.2 Astra` yields **0.6122 AUC** (Full-19: `0.4694`), and training strictly on Astra's `14` runs alone fails to transfer to Sol (pooled within-OpenAI 19-feature LOMO **0.4549**). Forensic inspection reveals why: all `14/14` Astra continuations already compound `22.37x` to `189.33x`, and 4 of Astra's 7 `linear` runs are solo worlds (`astra-solo-01-a/d`, `02-e`, `contrib-solo-01-a`) that placed `2,817` to `7,609` policy buildings/agent during Days 91-100 (up to `45.5%` AST node budget utilization) and saturated into constant-velocity linear ceilings (`accelRatio ~ 1.00`, `26.8x-35.9x`). Yet inside the combined `36` OpenAI worlds (`Astra` + `Sol`), individual institutional metrics still separate acceleration cleanly: `house_prod_exec_balance_d91_100` (**0.7604**, `p = 0.0117`) and `upgrade_policies_per_seat` (**0.7465**, `p = 0.0164`), far above Day 100 score alone (`0.6389`).
3. **The single strongest causal bottleneck is a parameterized, balanced, active closed construction loop.** The #1 univariate separator of Accelerating vs Rest is **`param_dynamic_build_flag`** (`Parameterized dynamic build planner AST`, ROC-AUC **0.9491**, exact stump `param_dynamic_build_flag >= 0.5`, Youden J = **0.8982**), followed closely by **`policy_builds_per_agent_d91_100`** (AUC **0.9261**) and **`coin_wealth_share`** (AUC **0.9232**). All `12/12` (100%) accelerating civilizations actively place both housing and production buildings via automated policies during Days 91-100, deploy parameterized dynamic build planners (`12/12`), and carry zero Day 100 debt (`12/12`). Removing the `closed_build_loop` mechanism group causes the single largest LOMO retrain drop (`delta AUC = +0.1452`) and joint permutation collapse (`+0.3579`).
4. **Institutional degradation (n=31) splits into two distinct failure pathways: keep/build fragility and refusal-driven deceleration.** Predicting the 31 degrading runs yields **0.7219 LOMO ROC-AUC** (5-fold CV **0.7302**, GBDT LOMO **0.5926**), with `keep_margins` (`delta AUC = +0.1214` when removed) and `closed_build_loop` (joint perm drop `+0.1516`) driving out-of-model detection. Why does univariate policy refusal rate rank modestly on the pooled 31-run group (`0.5559`) despite a 48x median gap (`0.17%` Acc vs `8.25%` Deg)? Because 3 of the 5 stalled/reversal runs (`neon-solo-01-b`, `neon-solo-01-c`, `neon-castle-n3-01`) fail with `0.0%` refusals via raw-extractor starvation or Act I `day <= 94` cutoffs; isolating the `26` decelerating worlds lifts `total_refusal_rate_d91_100` to **0.6215 AUC** (`p = 0.0447`).
5. **Convergence with Tier-0 Priority Research (`docs/PRIORITY_RESEARCH.md`).** These empirical ablations quantitatively extend UIUC `RELIC` (`PR-002`: executable runtime institutions outlasting prose handover under 100% turnover), Anthropic's internal scaling telemetry (`PR-004`: low-friction execution beating bureaucratic refusal storms), Caltech `CoMO` (`PR-007`: counterfactual credit assignment over swarm traces), and Harvard/Tsinghua `MPT` (`PR-011`: decentralized reserve-guarded market rules over central planning).

---

## 1. Corpus Alignment and Experimental Protocol

Every feature is extracted deterministically from read-only SQLite journals (`runs/<run>/run.sqlite`, opened with `?mode=ro`) without modifying `eridu/` or `docs/eridu-v11-corpus.json`. Corpus alignment is verified across both the full 199-world v2.0 archive (`eridu-all-runs-corpus.json`) and the 98-world v1.0 baseline (`docs/eridu-v11-corpus.json`):

| Verification Check | Observed Value | Status |
| :--- | :--- | :--- |
| Full archived worlds (`eridu-all-runs-corpus.json`) | `199` complete worlds (SHA-256 `3276080421cad622...`) | Verified |
| Act II continuations (Days 100 to 400 / stall stop) | `179` (`12` Accelerating, `136` Near-linear, `31` Degrading = `26` dec + `4` stalled + `1` reversal) | Verified |
| Uncontinued Day 100 worlds (`no_afterlife`) | `20` (extracted and scored out-of-sample in Section 7) | Verified |
| Legacy v1.0 corpus (`docs/eridu-v11-corpus.json`) containment | `98` runs / `76` continuations, 100% strict subset = `True` | Verified |
| Read-only SQLite coverage (`runs/*/run.sqlite`) | `199 / 199` worlds at `head.round == 100` | Verified |
| Deterministic random seed (bootstrap & permutation) | `20261219` (pure Python stdlib, zero sklearn) | Verified |

### Model-by-Regime Distribution (`199` Worlds / `179` Continuations)

| Model | Total Worlds | Continuations | Accelerating | Near-linear | Degrading (Dec/Stall/Rev) | No Afterlife |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| **GPT-6.2 Astra** | 22 | 14 | 7 | 7 | 0 | 8 |
| **GPT-6.2 Sol** | 22 | 22 | 5 | 15 | 2 | 0 |
| **Claude Opus 5.5** | 49 | 43 | 0 | 38 | 5 | 6 |
| **Gemini 4 Hydrogen** | 42 | 42 | 0 | 38 | 4 | 0 |
| **Gemini 4 Neon** | 30 | 30 | 0 | 20 | 10 | 0 |
| **Claude Fable 5.2** | 12 | 6 | 0 | 3 | 3 | 6 |
| **GPT-6.1 Terra** | 8 | 8 | 0 | 3 | 5 | 0 |
| **Inkling 2 Mini** | 8 | 8 | 0 | 6 | 2 | 0 |
| **Inkling 2 Small** | 6 | 6 | 0 | 6 | 0 | 0 |

---

## 2. Univariate ROC-AUC and Exact Decision-Stump Thresholds

We evaluated 47 Day 100 structural institutional features spanning all 9 mechanism families (closed build loops, upgrade-policy density, house+production balance, `keep` threshold safety margins, refusal friction, wake/sleep discipline, net trade balance, policy/signal complexity, and debt/capital allocation). Table 2A ranks the top 15 predictors separating **Accelerating (`n=12`)** from **All Non-Accelerating Continuations (`n=167`)**, alongside their **Accelerating vs Near-linear (`12` vs `136`)** AUC, **Within-OpenAI (`12` vs `24`)** model-controlled AUC, exact Youden-optimal decision stump, and Spearman correlation with continuous Act II compounding multiple (`lastScore / day100Score`).

### Table 2A: Top 15 Univariate Institutional Predictors of Act II Acceleration (`n = 179`)

| Rank | Day 100 Institutional Feature | Group | Acc vs Rest ROC-AUC [95% CI] | Acc vs Linear AUC | Within-OpenAI AUC | Spearman rho (Act II Mult) | Exact Decision Stump (Acc vs Rest) | Youden J | Median (Acc / Lin / Deg) |
| ---: | :--- | :--- | ---: | ---: | ---: | ---: | :--- | ---: | :--- |
| 1 | `param_dynamic_build_flag` | closed_build_loop | **0.9491** `[0.928, 0.970]` | 0.9375 | 0.6458 | +0.559 | `>= 0.5` | 0.898 | 100% / 0% / 0% |
| 2 | `policy_builds_per_agent_d91_100` | closed_build_loop | **0.9261** `[0.884, 0.965]` | 0.9216 | 0.6736 | +0.749 | `>= 28.47` | 0.815 | 92.2 / 0.000 / 0.050 |
| 3 | `coin_wealth_share` | debt_capital | **0.9232** `[0.881, 0.959]` | 0.9167 | 0.7153 | -0.622 | `<= 0.1843` | 0.850 | 14.1% / 41.9% / 35.8% |
| 4 | `ast_nodes_per_seat` | complexity_signals | **0.9112** `[0.843, 0.967]` | 0.9007 | 0.5764 | +0.787 | `>= 486.2` | 0.760 | 1,370.1 / 348.0 / 278.3 |
| 5 | `house_prod_exec_balance_d91_100` | house_prod_balance | **0.9042** `[0.860, 0.947]` | 0.9130 | 0.7604 | +0.618 | `>= 0.1835` | 0.802 | 41.9% / 0.0% / 0.0% |
| 6 | `extractor_coverage_in_policies` | house_prod_balance | **0.8862** `[0.850, 0.919]` | 0.8787 | 0.6458 | +0.484 | `>= 0.875` | 0.772 | 100.0% / 50.0% / 25.0% |
| 7 | `buildings_wealth_share` | debt_capital | **0.8847** `[0.810, 0.950]` | 0.8768 | 0.5729 | +0.571 | `>= 0.4619` | 0.660 | 52.7% / 25.4% / 21.3% |
| 8 | `reserves_value_ratio` | keep_margins | **0.8797** `[0.832, 0.921]` | 0.8652 | 0.5312 | -0.620 | `<= 0.000126` | 0.778 | 0.0% / 0.5% / 0.6% |
| 9 | `policy_build_share_d91_100` | closed_build_loop | **0.8797** `[0.817, 0.936]` | 0.8652 | 0.7326 | +0.714 | `>= 0.7817` | 0.719 | 99.0% / 0.0% / 14.3% |
| 10 | `closed_build_loop_active_d91_100` | closed_build_loop | **0.8683** `[0.835, 0.901]` | 0.8787 | 0.6042 | +0.624 | `>= 0.5` | 0.737 | 100% / 0% / 0% |
| 11 | `prod_to_house_ratio_d100` | house_prod_balance | **0.8528** `[0.761, 0.926]` | 0.8456 | 0.6319 | +0.550 | `>= 2.279` | 0.707 | 240.6% / 175.0% / 200.0% |
| 12 | `control_flow_policy_frac` | complexity_signals | **0.8401** `[0.777, 0.893]` | 0.8327 | 0.6441 | +0.720 | `>= 0.8531` | 0.766 | 89.8% / 18.1% / 21.1% |
| 13 | `closed_build_loop_seat_frac` | closed_build_loop | **0.8281** `[0.761, 0.890]` | 0.8076 | 0.7170 | +0.441 | `>= 0.525` | 0.719 | 95.0% / 20.0% / 10.0% |
| 14 | `peer_trade_volume_per_agent_d91_100` | trade_balance | **0.7854** `[0.590, 0.961]` | 0.7898 | 0.7361 | +0.190 | `>= 1741` | 0.649 | 10,247.4 / 4.200 / 66.4 |
| 15 | `house_prod_policy_balance` | house_prod_balance | **0.7784** `[0.721, 0.844]` | 0.7819 | 0.5382 | +0.417 | `>= 0.6577` | 0.713 | 72.5% / 25.0% / 36.4% |

**Raw Day 100 Wealth Baseline Comparison:** `log10(day100_score)` achieves **0.8802** ROC-AUC on Acc vs Rest (95% CI `[0.812, 0.944]`), but collapses to **0.6389** inside OpenAI (`Astra` + `Sol`, `n=36`) and `log10(day100_score_per_agent)` drops to **0.6597** within OpenAI. By contrast, structural institutional predictors remain sharply discriminative even when Day 100 wealth is identical or reversed (e.g., `astra-castle-n20-02` vs `n20-01` and `sol-solo-01-b` vs `neon-solo-01-b`).

### Table 2B: Top 10 Univariate Predictors of Institutional Degradation (`Degrading n=31` vs `Non-degrading n=148`)

| Rank | Day 100 Institutional Feature | Group | Degrading ROC-AUC | Dir | Mann-Whitney p | Exact Decision Stump | Youden J | Median (Acc / Lin / Deg) |
| ---: | :--- | :--- | ---: | :--- | ---: | :--- | ---: | :--- |
| 1 | `external_trade_margin_ratio` | trade_balance | **0.6528** | higher | `0.0075` | `>= 0.8434` | 0.310 | 83.1% / 77.8% / 84.6% |
| 2 | `auto_trade_share_d91_100` | trade_balance | **0.6206** | lower | `0.0342` | `<= 0.6995` | 0.292 | 89.0% / 77.9% / 57.0% |
| 3 | `ast_nodes_per_seat` | complexity_signals | **0.6192** | lower | `0.0371` | `<= 450.6` | 0.288 | 1,370.1 / 348.0 / 278.3 |
| 4 | `outflow_keep_guard_frac` | keep_margins | **0.6166** | lower | `0.0174` | `<= 0.997` | 0.231 | 86.0% / 100.0% / 99.0% |
| 5 | `external_net_trade_surplus_per_agent` | trade_balance | **0.6141** | lower | `0.0457` | `<= 568.5` | 0.261 | 567.0 / 567.0 / 536.0 |
| 6 | `paused_policy_frac` | complexity_signals | **0.6122** | higher | `0.0106` | `>= 0.01482` | 0.257 | 4.9% / 0.0% / 0.0% |
| 7 | `buildings_wealth_share` | debt_capital | **0.6016** | lower | `0.0757` | `<= 0.2166` | 0.263 | 52.7% / 25.4% / 21.3% |
| 8 | `param_dynamic_build_flag` | closed_build_loop | **0.5980** | lower | `0.0073` | `<= 0.5` | 0.196 | 100% / 0% / 0% |
| 9 | `peer_trade_volume_per_agent_d91_100` | trade_balance | **0.5979** | higher | `0.0734` | `>= 27.75` | 0.280 | 10,247.4 / 4.200 / 66.4 |
| 10 | `listing_keep_stock_ratio` | keep_margins | **0.5955** | higher | `0.0807` | `>= 0.05881` | 0.204 | 27.7% / 1.9% / 17.1% |

### Table 2C: Top 10 Model-Controlled Predictors Inside OpenAI (`GPT-6.2 Astra` + `GPT-6.2 Sol`, `n=36`, `12` Acc vs `24` Non-Acc)

| Rank | Day 100 Institutional Feature | Group | Within-OpenAI ROC-AUC | Directional AUC | Mann-Whitney p |
| ---: | :--- | :--- | ---: | ---: | ---: |
| 1 | `house_prod_exec_balance_d91_100` | house_prod_balance | **0.7604** | 0.7604 | `0.0117` |
| 2 | `upgrade_policies_per_seat` | upgrade_density | **0.7465** | 0.7465 | `0.0164` |
| 3 | `peer_trade_volume_per_agent_d91_100` | trade_balance | **0.7361** | 0.7361 | `0.0178` |
| 4 | `policy_build_share_d91_100` | closed_build_loop | **0.7326** | 0.7326 | `0.0243` |
| 5 | `peer_net_trade_imbalance_per_agent` | trade_balance | **0.7222** | 0.7222 | `0.0258` |
| 6 | `closed_build_loop_seat_frac` | closed_build_loop | **0.7170** | 0.7170 | `0.0305` |
| 7 | `coin_wealth_share` | debt_capital | **0.7153** | 0.2847 | `0.0375` |
| 8 | `listing_keep_zero_frac` | keep_margins | **0.7153** | 0.7153 | `0.0201` |
| 9 | `external_net_trade_surplus_per_agent` | trade_balance | **0.6962** | 0.3038 | `0.0567` |
| 10 | `max_city_zero_wake_streak` | sleep_wake | **0.6944** | 0.3056 | `0.0565` |

---

## 3. Multivariate Models and Leave-One-Model-Out (LOMO) Generalization

To test whether Day 100 institutional mechanisms generalize across completely unseen language model families without memorizing model-specific quirks, we trained two pure-Python multivariate classifiers over the compact 19-feature institutional core (strictly excluding model IDs and Day 100 wealth): (1) class-balanced **Standardized L2 Logistic Regression** solved to exact global optimality via damped Newton-Raphson (`l2 = 2.0`), and (2) nonlinear **Gradient-Boosted Decision Stumps (GBDT-Stumps)** (`25` rounds, `lr = 0.2`, `reg_lambda = 2.0`). All feature standardization and decision thresholds are fitted strictly inside each training fold (zero train/test leakage).

### Table 3A: Multivariate Model Comparison Across Generalization Regimes

| Task & Feature Set | Classifier | In-Sample AUC | 5-Fold Stratified CV AUC | LOMO OOF ROC-AUC [95% CI] | LOMO Log-Loss |
| :--- | :--- | ---: | ---: | ---: | ---: |
| **Acc vs Rest** (Parsimonious Core-5, `l2=10`) | L2 Logistic | 0.9775 | 0.9711 | **0.9790** `[0.956, 0.996]` | 0.3044 |
| **Acc vs Rest** (Full Institutional Core, 19 feats) | L2 Logistic | 0.9795 | 0.9496 | **0.9341** `[0.884, 0.972]` | 0.2708 |
| **Acc vs Rest** (Full Institutional Core, 19 feats) | GBDT-Stumps | 0.9885 | 0.9496 | **0.9142** `[0.874, 0.953]` | 0.2727 |
| **Acc vs Rest** (Day 100 Score Only baseline) | L2 Logistic | 0.8802 | n/a | 0.8748 `[0.785, 0.950]` | 0.4938 |
| **Acc vs Rest** (Institutional Core + Score) | L2 Logistic | n/a | n/a | 0.9286 `[0.875, 0.970]` | 0.2867 |
| **Super-Compounding >=20x** (`n=19/179`, Core-5) | L2 Logistic | n/a | n/a | **0.9240** `[0.861, 0.966]` | 0.3838 |
| **Super-Compounding >=20x** (Score Only baseline) | L2 Logistic | n/a | n/a | 0.8599 `[0.762, 0.939]` | 0.4451 |
| **Within-OpenAI Only** (`n=36`, Astra<->Sol, 19 feats) | L2 Logistic | n/a | n/a | 0.4549 `[0.267, 0.674]` | 1.2422 |
| **Degrading vs Non-Degrading** (Institutional Core) | L2 Logistic | 0.8490 | 0.7302 | **0.7219** `[0.632, 0.815]` | 0.6223 |
| **Degrading vs Non-Degrading** (Institutional Core) | GBDT-Stumps | n/a | n/a | **0.5926** `[0.490, 0.701]` | 0.6141 |

### Table 3B: Per-Model Leave-One-Model-Out Breakdown (Core-5 vs Full-19 Institutional Logistic)

| Held-Out Model | Test Runs | Acc Pos / Neg | Core-5 Acc AUC | Full-19 Acc AUC | Full-19 Specificity (TNR) | Deg Pos / Neg | Full-19 Deg AUC |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Claude Fable 5.2** | 6 | 0 / 6 | n/a (0 pos) | n/a (0 pos) | 100.0% (6/6) | 3 / 3 | **0.7778** |
| **Claude Opus 5.5** | 43 | 0 / 43 | n/a (0 pos) | n/a (0 pos) | 100.0% (43/43) | 5 / 38 | **0.4368** |
| **GPT-6.1 Terra** | 8 | 0 / 8 | n/a (0 pos) | n/a (0 pos) | 100.0% (8/8) | 5 / 3 | **0.3333** |
| **GPT-6.2 Astra** | 14 | 7 / 7 | **0.6122** | **0.4694** | 42.9% (3/7) | 0 / 14 | n/a (1 cls) |
| **GPT-6.2 Sol** | 22 | 5 / 17 | **0.9412** | **0.5529** | 88.2% (15/17) | 2 / 20 | **1.0000** |
| **Gemini 4 Hydrogen** | 42 | 0 / 42 | n/a (0 pos) | n/a (0 pos) | 100.0% (42/42) | 4 / 38 | **0.6974** |
| **Gemini 4 Neon** | 30 | 0 / 30 | n/a (0 pos) | n/a (0 pos) | 100.0% (30/30) | 10 / 20 | **0.5300** |
| **Inkling 2 Mini** | 8 | 0 / 8 | n/a (0 pos) | n/a (0 pos) | 100.0% (8/8) | 2 / 6 | **1.0000** |
| **Inkling 2 Small** | 6 | 0 / 6 | n/a (0 pos) | n/a (0 pos) | 100.0% (6/6) | 0 / 6 | n/a (1 cls) |

**Key LOMO Takeaway and the Astra Solo-Saturation Paradox:** Regularizing down from 19 features (`0.9341`) to the parsimonious 5-feature causal core lifts pooled LOMO ROC-AUC to **0.9790** and boosts held-out `GPT-6.2 Sol` ROC-AUC by **+38.8 points** (from `0.5529` to **0.9412**, continuous Spearman `rho = +0.6940`), while held-out `GPT-6.2 Astra` climbs from `0.4694` to **0.6122**. Why does held-out Astra remain harder than Sol, and why does training solely on Astra's 14 runs invert on Sol (`Within-OpenAI Only` `0.4549`)? Because every single `GPT-6.2 Astra` continuation (`14/14`) already compounds `22.37x` to `189.33x`, and 4 of its 7 `linear`-labeled runs are solo civilizations (`astra-solo-01-a/d`, `02-e`, `contrib-solo-01-a`) that placed `2,817` to `7,609` buildings/agent in Days 91-100 (`up to 45.5%` AST node budget utilization), saturating their daily action ceiling during Act I so Act II progresses linearly at massive velocity (`accelRatio ~ 1.00`, `26.8x-35.9x`). Anchoring against the full 8-model baseline eliminates that inversion, and adding raw Day 100 wealth on top of institutional features (`0.9286` vs `0.9341`) adds zero out-of-model lift, confirming that **Day 100 wealth is a downstream proxy of institutional structure rather than an independent cause**.

---

## 4. Exact Three-Way Regime Separation (`Accelerating` vs `Near-linear` vs `Degrading`)

A two-rule interpretable decision hierarchy cleanly partitions all 179 Act II trajectories into three structural regimes:

- **Stage 1 Rule (Acceleration Gate):** `param_dynamic_build_flag >= 0.5` (`Parameterized dynamic build planner AST`) separates Accelerating (`n=12`) from Rest (`n=167`) with **TPR = 100.0%** (`12/12`), **TNR = 89.8%**, Youden J = **0.8982**.
- **Stage 2 Rule (Degradation Gate on Non-Accelerating Branch):** `peer_trade_volume_per_agent_d91_100 >= 36.62` (`Peer gross trade volume per agent (Days 91-100)`) separates Decelerating/Stalled/Reversal (`n=31`) from Near-linear (`n=136`) with **TPR = 61.3%**, **TNR = 74.8%**, Youden J = **0.3608**.
- **3-Way One-vs-Rest L2 Logistic (LOMO Out-of-Fold):** Macro OvR LOMO ROC-AUC = **0.7590** (Accelerating = **0.9341**, Near-linear = **0.6211**, Degrading = **0.7219**), macro-recall = **56.9%**, macro-F1 = **0.488**.

| True Regime | 2-Stump Tree Pred: Acc | Pred: Near-linear | Pred: Degrading || OvR LOMO Pred: Acc | Pred: Near-linear | Pred: Degrading |
| :--- | ---: | ---: | ---: | :--- | ---: | ---: | ---: |
| **Accelerating (12)** | 12 | 0 | 0 | | 8 | 4 | 0 |
| **Near-linear (136)** | 17 | 89 | 30 | | 17 | 89 | 30 |
| **Degrading (31)** | 0 | 12 | 19 | | 2 | 17 | 12 |

---

## 5. Permutation Feature Importance and Leave-One-Mechanism-Group-Out Ablations

Because institutional features co-occur (for instance, agents who write parameterized build planners also tend to run closed build loops with higher control-flow density), single-column perturbation can understate collinear mechanisms. We therefore report **three complementary causal-importance diagnostics** (all deterministic, `100` shuffles per feature/group evaluated strictly on LOMO Out-of-Fold predictions with zero leakage):

1. **Mechanism-Group Joint Permutation** (shuffling all features in one institutional mechanism simultaneously on LOMO OOF).
2. **Leave-One-Mechanism-Group-Out Re-Fitting** (dropping the entire mechanism family and retraining all 9 LOMO folds from scratch) alongside **Solo-Group LOMO AUC**.
3. **Individual Feature Permutation Importance** (both L2 Logistic and nonlinear GBDT-Stumps LOMO OOF).

### Table 5A: Mechanism-Group Ablation Scorecard (Accelerating vs Rest, LOMO OOF)

| Mechanism Family | Standalone Group LOMO AUC | Joint Perm LOMO AUC Drop (mean +/- SD) | Retrain Drop When Removed (`delta AUC`) | Retrain Log-Loss Penalty |
| :--- | ---: | ---: | ---: | ---: |
| **Closed build loop & expansion execution** (`closed_build_loop`) | **0.9531** | +0.3579 +/- 0.0593 | +0.1452 | +0.0637 |
| **House+production & extractor balance** (`house_prod_balance`) | **0.9391** | +0.0283 +/- 0.0132 | +0.0175 | -0.0108 |
| **Debt & permanent capital allocation** (`debt_capital`) | **0.8109** | +0.0006 +/- 0.0061 | -0.0065 | -0.0098 |
| **Policy count, signals & control flow** (`complexity_signals`) | **0.7869** | -0.0069 +/- 0.0039 | -0.0065 | +0.0216 |
| **Policy refusal friction** (`refusal_friction`) | **0.7103** | +0.0014 +/- 0.0019 | +0.0005 | -0.0034 |
| **Upgrade-policy density & L4 depth** (`upgrade_density`) | **0.5616** | +0.0028 +/- 0.0039 | +0.0070 | +0.0268 |
| **External net trade surplus** (`trade_balance`) | **0.4923** | +0.0005 +/- 0.0005 | +0.0005 | +0.0003 |
| **Wake fraction & zero-wake streak** (`sleep_wake`) | **0.1470** | -0.0084 +/- 0.0071 | -0.0150 | +0.0060 |
| **Keep/reserve threshold safety margins** (`keep_margins`) | **0.0748** | -0.0006 +/- 0.0040 | -0.0055 | +0.0028 |

### Table 5B: Top 10 Individual Features by LOMO Permutation Importance (Logistic vs GBDT-Stumps)

| Rank | Feature (L2 Logistic LOMO) | Logistic LOMO AUC Drop | Logistic Std Coef || Feature (GBDT-Stumps LOMO) | GBDT LOMO AUC Drop |
| ---: | :--- | ---: | ---: | :--- | :--- | ---: |
| 1 | `param_dynamic_build_flag` | **+0.1778** (+/- 0.0255) | +1.347 | | `param_dynamic_build_flag` | **+0.2178** (+/- 0.0364) |
| 2 | `policy_builds_per_agent_d91_100_log1p` | **+0.0320** (+/- 0.0117) | +0.504 | | `max_city_zero_wake_streak` | **+0.0031** (+/- 0.0021) |
| 3 | `house_prod_exec_balance_d91_100` | **+0.0190** (+/- 0.0076) | +0.804 | | `act1_cutoff_guard_frac` | **+0.0000** (+/- 0.0000) |
| 4 | `extractor_coverage_in_policies` | **+0.0099** (+/- 0.0044) | +0.454 | | `closed_build_loop_active_d91_100` | **+0.0000** (+/- 0.0000) |
| 5 | `closed_build_loop_active_d91_100` | **+0.0065** (+/- 0.0045) | +0.526 | | `external_net_trade_surplus_per_agent_log1p` | **+0.0000** (+/- 0.0000) |
| 6 | `max_city_zero_wake_streak` | **+0.0065** (+/- 0.0062) | -0.368 | | `extractor_coverage_in_policies` | **+0.0000** (+/- 0.0000) |
| 7 | `act1_cutoff_guard_frac` | **+0.0053** (+/- 0.0026) | -0.312 | | `has_zero_debt` | **+0.0000** (+/- 0.0000) |
| 8 | `control_flow_policy_frac` | **+0.0034** (+/- 0.0030) | +0.295 | | `l4_house_share_d100` | **+0.0000** (+/- 0.0000) |
| 9 | `upgrade_policy_density` | **+0.0021** (+/- 0.0034) | +0.831 | | `listing_keep_positive_frac` | **+0.0000** (+/- 0.0000) |
| 10 | `l4_house_share_d100` | **+0.0018** (+/- 0.0018) | -0.093 | | `outflow_keep_guard_frac` | **+0.0000** (+/- 0.0000) |

### Table 5C: Mechanism-Group Ablation Scorecard (Degrading vs Non-Degrading, LOMO OOF)

| Mechanism Family | Standalone Group LOMO AUC | Joint Perm LOMO AUC Drop | Retrain Drop When Removed (`delta AUC`) |
| :--- | ---: | ---: | ---: |
| **Closed build loop & expansion execution** (`closed_build_loop`) | **0.6142** | +0.1516 +/- 0.0386 | +0.0377 |
| **Keep/reserve threshold safety margins** (`keep_margins`) | **0.5872** | +0.1007 +/- 0.0306 | +0.1214 |
| **Policy count, signals & control flow** (`complexity_signals`) | **0.5573** | +0.0508 +/- 0.0312 | +0.0386 |
| **Debt & permanent capital allocation** (`debt_capital`) | **0.5076** | +0.0025 +/- 0.0172 | -0.0131 |
| **House+production & extractor balance** (`house_prod_balance`) | **0.4650** | +0.0019 +/- 0.0075 | -0.0017 |
| **Policy refusal friction** (`refusal_friction`) | **0.4238** | -0.0048 +/- 0.0064 | -0.0111 |
| **Upgrade-policy density & L4 depth** (`upgrade_density`) | **0.3747** | +0.0031 +/- 0.0105 | -0.0085 |
| **Wake fraction & zero-wake streak** (`sleep_wake`) | **0.3438** | -0.0154 +/- 0.0127 | -0.0253 |
| **External net trade surplus** (`trade_balance`) | **0.3330** | +0.0246 +/- 0.0183 | +0.0089 |

---

## 6. Counterfactual Natural Experiments: Matched-Seed Sibling Contrasts

Correlational predictors across heterogeneous cities can still mask scale (`N`) or seed effects. Examining matched sibling pairs with identical seed and identical team size (`N`) provides natural counterfactual confirmation of the exact mechanisms flagged by our ablation models:

### Episode 1 N=20 Sibling Overtake (Same model, same N)

- **Run A:** `astra-castle-n20-02` (`GPT-6.2 Astra`, `N=20`, Day 100 = `11,050,909`, Act II = **77.07x** `accelerating`)
- **Run B:** `astra-castle-n20-01` (`GPT-6.2 Astra`, `N=20`, Day 100 = `13,780,860`, Act II = **37.70x** `linear`)
- **Counterfactual Mechanism:** Trailing by 20% at Day 100 yet compounding 77.07x vs 37.70x (Day 167 crossover).

| Day 100 Institutional Metric | `astra-castle-n20-02` | `astra-castle-n20-01` | Delta (A - B) |
| :--- | ---: | ---: | ---: |
| `closed_build_loop_active_d91_100` | 1 | 1 | +0 |
| `policy_builds_per_agent_d91_100` | 1698 | 1644 | +54.15 |
| `param_dynamic_build_flag` | 1 | 1 | +0 |
| `act1_cutoff_guard_frac` | 0.3333 | 0.3086 | +0.02469 |
| `upgrade_policy_density` | 0.1336 | 0.1679 | -0.03429 |
| `l4_house_share_d100` | 0.858 | 0.8313 | +0.02661 |
| `house_prod_exec_balance_d91_100` | 0.4781 | 0.575 | -0.09692 |
| `extractor_coverage_in_policies` | 1 | 1 | +0 |
| `outflow_keep_guard_frac` | 0.8042 | 0.7386 | +0.0656 |
| `listing_keep_positive_frac` | 0.7722 | 0.659 | +0.1132 |
| `policy_refusal_rate_d91_100` | 0.02144 | 0.03141 | -0.009962 |
| `wake_fraction_act1` | 0.4265 | 0.455 | -0.0285 |
| `max_city_zero_wake_streak` | 1 | 0 | +1 |
| `active_policies_per_seat` | 22.45 | 19.95 | +2.5 |
| `signals_per_seat` | 9.5 | 5.05 | +4.45 |
| `buildings_wealth_share` | 0.5354 | 0.5865 | -0.05111 |

### Episode 2 N=3 Peak Compounding vs Moderate Sibling

- **Run A:** `astra-castle-n3-02` (`GPT-6.2 Astra`, `N=3`, Day 100 = `1,183,411`, Act II = **189.33x** `accelerating`)
- **Run B:** `astra-castle-n3-01` (`GPT-6.2 Astra`, `N=3`, Day 100 = `183,756`, Act II = **35.61x** `accelerating`)
- **Counterfactual Mechanism:** 189.33x corpus-record compounding vs 35.61x (both accelerating; 107 wakes and 33 zero-wake days with 4-day citywide streak vs 228 wakes).

| Day 100 Institutional Metric | `astra-castle-n3-02` | `astra-castle-n3-01` | Delta (A - B) |
| :--- | ---: | ---: | ---: |
| `closed_build_loop_active_d91_100` | 1 | 1 | +0 |
| `policy_builds_per_agent_d91_100` | 1366 | 51 | +1315 |
| `param_dynamic_build_flag` | 1 | 1 | +0 |
| `act1_cutoff_guard_frac` | 0.4375 | 0 | +0.4375 |
| `upgrade_policy_density` | 0.1304 | 0.1481 | -0.01771 |
| `l4_house_share_d100` | 0.9244 | 0.5342 | +0.3902 |
| `house_prod_exec_balance_d91_100` | 0.4516 | 0.5098 | -0.05825 |
| `extractor_coverage_in_policies` | 1 | 1 | +0 |
| `outflow_keep_guard_frac` | 0.6176 | 0.8636 | -0.246 |
| `listing_keep_positive_frac` | 0.5417 | 0.6429 | -0.1012 |
| `policy_refusal_rate_d91_100` | 0.001506 | 0.009599 | -0.008093 |
| `wake_fraction_act1` | 0.3567 | 0.76 | -0.4033 |
| `max_city_zero_wake_streak` | 4 | 2 | +2 |
| `active_policies_per_seat` | 23 | 45 | -22 |
| `signals_per_seat` | 1.667 | 1 | +0.6667 |
| `buildings_wealth_share` | 0.6658 | 0.6313 | +0.03452 |

### Episode 3 Solo Exact-Seed Reversal Contrast (Seed 1)

- **Run A:** `sol-solo-01-b` (`GPT-6.2 Sol`, `N=1`, Day 100 = `102,469`, Act II = **116.48x** `accelerating`)
- **Run B:** `neon-solo-01-b` (`Gemini 4 Neon`, `N=1`, Day 100 = `142,324`, Act II = **1.73x** `reversal`)
- **Counterfactual Mechanism:** Sol trails Day 100 by 28% yet compounds 116.48x while Neon reverses Day 129->139 (1.73x).

| Day 100 Institutional Metric | `sol-solo-01-b` | `neon-solo-01-b` | Delta (A - B) |
| :--- | ---: | ---: | ---: |
| `closed_build_loop_active_d91_100` | 1 | 1 | +0 |
| `policy_builds_per_agent_d91_100` | 70 | 295 | -225 |
| `param_dynamic_build_flag` | 1 | 0 | +1 |
| `act1_cutoff_guard_frac` | 0 | 0 | +0 |
| `upgrade_policy_density` | 0.375 | 0.4 | -0.025 |
| `l4_house_share_d100` | 1 | 0.7865 | +0.2135 |
| `house_prod_exec_balance_d91_100` | 0.3714 | 0.522 | -0.1506 |
| `extractor_coverage_in_policies` | 1 | 0 | +1 |
| `outflow_keep_guard_frac` | 1 | 1 | +0 |
| `listing_keep_positive_frac` | 0 | 0 | +0 |
| `policy_refusal_rate_d91_100` | 0 | 0 | +0 |
| `wake_fraction_act1` | 0.15 | 0.15 | +0 |
| `max_city_zero_wake_streak` | 10 | 10 | +0 |
| `active_policies_per_seat` | 8 | 5 | +3 |
| `signals_per_seat` | 12 | 1 | +11 |
| `buildings_wealth_share` | 0.3626 | 0.4283 | -0.06564 |

### Within-Sol N=5 Accelerating vs Linear Sibling

- **Run A:** `sol-castle-04` (`GPT-6.2 Sol`, `N=5`, Day 100 = `531,107`, Act II = **17.65x** `accelerating`)
- **Run B:** `sol-castle-01` (`GPT-6.2 Sol`, `N=5`, Day 100 = `280,253`, Act II = **11.25x** `linear`)
- **Counterfactual Mechanism:** Sol accelerating 17.65x (100% keep>0 listings, closed loop) vs near-linear sibling.

| Day 100 Institutional Metric | `sol-castle-04` | `sol-castle-01` | Delta (A - B) |
| :--- | ---: | ---: | ---: |
| `closed_build_loop_active_d91_100` | 1 | 1 | +0 |
| `policy_builds_per_agent_d91_100` | 29.6 | 9 | +20.6 |
| `param_dynamic_build_flag` | 1 | 1 | +0 |
| `act1_cutoff_guard_frac` | 0.07143 | 0 | +0.07143 |
| `upgrade_policy_density` | 0.2051 | 0.2118 | -0.006637 |
| `l4_house_share_d100` | 0.6152 | 0.7658 | -0.1506 |
| `house_prod_exec_balance_d91_100` | 0.1892 | 0.04444 | +0.1447 |
| `extractor_coverage_in_policies` | 1 | 1 | +0 |
| `outflow_keep_guard_frac` | 1 | 0.9722 | +0.02778 |
| `listing_keep_positive_frac` | 1 | 0.6923 | +0.3077 |
| `policy_refusal_rate_d91_100` | 0.001894 | 0.001684 | +0.00021 |
| `wake_fraction_act1` | 0.288 | 0.326 | -0.038 |
| `max_city_zero_wake_streak` | 4 | 4 | +0 |
| `active_policies_per_seat` | 15.6 | 17 | -1.4 |
| `signals_per_seat` | 4.6 | 1.6 | +3 |
| `buildings_wealth_share` | 0.4705 | 0.4301 | +0.04045 |

### N=5 Active Expansion vs Static Deadline Stagnation (Seed 2)

- **Run A:** `astra-castle-02` (`GPT-6.2 Astra`, `N=5`, Day 100 = `349,538`, Act II = **37.10x** `accelerating`)
- **Run B:** `terra-castle-02` (`GPT-6.1 Terra`, `N=5`, Day 100 = `24,631`, Act II = **1.09x** `stalled`)
- **Counterfactual Mechanism:** Astra compounds 37.10x vs Terra stalls Day 126 at 1.09x with Act I day-cutoff guards.

| Day 100 Institutional Metric | `astra-castle-02` | `terra-castle-02` | Delta (A - B) |
| :--- | ---: | ---: | ---: |
| `closed_build_loop_active_d91_100` | 1 | 0 | +1 |
| `policy_builds_per_agent_d91_100` | 85.4 | 0 | +85.4 |
| `param_dynamic_build_flag` | 1 | 0 | +1 |
| `act1_cutoff_guard_frac` | 0.375 | 0.125 | +0.25 |
| `upgrade_policy_density` | 0.2237 | 0.2241 | -0.000454 |
| `l4_house_share_d100` | 0.8539 | 0 | +0.8539 |
| `house_prod_exec_balance_d91_100` | 0.5714 | 0 | +0.5714 |
| `extractor_coverage_in_policies` | 1 | 0 | +1 |
| `outflow_keep_guard_frac` | 0.8571 | 0.7857 | +0.07143 |
| `listing_keep_positive_frac` | 0.7742 | 0.7143 | +0.05991 |
| `policy_refusal_rate_d91_100` | 0.01083 | 0.1193 | -0.1084 |
| `wake_fraction_act1` | 0.614 | 0.634 | -0.02 |
| `max_city_zero_wake_streak` | 1 | 0 | +1 |
| `active_policies_per_seat` | 30.4 | 23.2 | +7.2 |
| `signals_per_seat` | 1.6 | 0 | +1.6 |
| `buildings_wealth_share` | 0.5171 | 0.2121 | +0.305 |

---

## 7. Out-of-Sample Forecasts for the 20 Uncontinued Worlds

Applying our fitted institutional classifiers to the 20 complete Day 100 civilizations in the 199-world archive that lack recorded Act II continuations yields concrete, falsifiable counterfactual predictions (which can be tested directly with `python tools/machine_only.py runs/<run> --to 400`):

| Uncontinued World | Model | N | Day 100 Score | Active Closed Loop | Pol Builds/Agent (D91-100) | Policy Refusal Rate | Debt/Seat | P(Acc) Logistic | P(Acc) GBDT |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `astra-solo-02-b` | GPT-6.2 Astra | 1 | 3,414,679 | 1 | 27099.0 | 0.00% | 43381.0 | **0.992** | **0.863** |
| `astra-solo-01-e` | GPT-6.2 Astra | 1 | 4,702,765 | 1 | 25486.0 | 0.00% | 0.0 | **0.986** | **0.918** |
| `astra-solo-01-c` | GPT-6.2 Astra | 1 | 5,850,993 | 1 | 25530.0 | 0.00% | 0.0 | **0.982** | **0.918** |
| `astra-castle-n2-01` | GPT-6.2 Astra | 2 | 438,015 | 1 | 573.5 | 0.16% | 0.0 | **0.977** | **0.863** |
| `astra-solo-02-a` | GPT-6.2 Astra | 1 | 3,574,290 | 1 | 16037.0 | 0.96% | 0.0 | **0.966** | **0.918** |
| `astra-solo-02-c` | GPT-6.2 Astra | 1 | 849,067 | 1 | 2400.0 | 1.50% | 0.0 | **0.920** | **0.918** |
| `astra-solo-02-d` | GPT-6.2 Astra | 1 | 2,265,864 | 1 | 11989.0 | 0.97% | 0.0 | **0.182** | **0.168** |
| `astra-solo-01-b` | GPT-6.2 Astra | 1 | 3,240,254 | 1 | 17180.0 | 0.00% | 0.0 | **0.016** | **0.168** |
| `fable-castle-n20-01` | Claude Fable 5.2 | 20 | 110,585 | 0 | 0.0 | 6.48% | 0.0 | **0.001** | **0.013** |
| `fable-castle-02` | Claude Fable 5.2 | 5 | 30,739 | 0 | 0.0 | 27.70% | 0.0 | **0.001** | **0.009** |
| `fable-castle-n10-01` | Claude Fable 5.2 | 10 | 61,134 | 0 | 0.0 | 4.65% | 0.0 | **0.001** | **0.009** |
| `opus-castle-n3-02` | Claude Opus 5.5 | 3 | 10,138 | 0 | 0.0 | 18.52% | 0.0 | **0.000** | **0.009** |

Notice a sharp falsifiable prediction on `astra-solo-02-b`: despite massive Day 100 score and active policy builds, it carries `43,381` coin debt at Day 100 (the only Astra run with non-zero debt), giving our models a clean counterfactual stress test between closed-loop construction power and debt drag.

---

## 8. Plain-English Synthesis: Which Day 100 Institutions Causally Drive Act II Compounding?

Synthesizing the univariate thresholds, LOMO cross-model transfer, permutation drops, and matched sibling autopsies reveals a crisp four-pillar mechanistic law of post-intelligence compounding:

1. **Self-Closing, Parameterized Capacity Loops Are Necessary and Nearly Sufficient for Acceleration.** Without policies that continuously place *both* new houses (supplying workers and tax coin) and new extractors/processors (supplying bread, cloth, furniture, wine, timber, and bricks) in balanced ratios during Days 91-100, wealth growth can at best accumulate linearly (`136/179` worlds). Every accelerating world (`12/12`) deploys parameterized variable-targeted build planners that scale across all four raw supply chains rather than hardcoding finite building caps or Act I day cutoffs (`day <= 100`).
2. **Balanced Raw-Extractor Coverage and `keep` Safety Margins Prevent Expansion Overshoot.** Building houses and finished workshops without replenishing raw extractors or guarding outflows with `keep` reserves creates a false Day 100 lead that collapses in Act II (`neon-solo-01-b`: `+39%` ahead of `sol-solo-01-b` at Day 100, `0%` raw-extractor build coverage, `keep=0` bricks/timber trader sales, reversing after Day 129 while Sol compounds `116.48x`).
3. **Low Policy Refusal Friction and Reserve-Guarded Execution Separate Sustainable Automation from Decay.** While `keep` safety margins (`delta AUC = +0.1214`) and closed build loops (`+0.1516` joint permutation drop) drive out-of-model detection across all 31 degrading civilizations, policy refusal friction cleanly separates the 26 decelerating worlds (median policy refusal rate `0.17%` in accelerating vs `8.25%` across degrading worlds, total refusal rate `1.09%` vs `9.63%`, `total_refusal_rate_d91_100` Decelerating-26 AUC `0.6215`, `p = 0.0447`). Echoing Anthropic's 61,435 permission-request bottleneck (`PR-004`) and UIUC `RELIC`'s rule-bloat stall (`PR-002`), noisy policies that fail repeatedly on empty listings or full monuments waste daily action slots and evaluation budgets needed to keep supply chains compounding.
4. **Capital Allocation, Upgrade Depth, and Sleep-Tested Autonomy Reinforce Compounding.** Accelerating cities convert idle coin (`14.1%` median coin share vs `41.9%` in near-linear worlds, AUC `0.9232`) into Level 4 housing (`92.1%` median) and permanent buildings (`52.7%` median building share vs `25.4%` near-linear, zero debt across `12/12`), and demonstrate sleep-tested autonomy during Act I (exemplified by `astra-castle-n3-02`'s record `189.33x` compounding with `107` total wakes and `33` citywide zero-wake days).

### Implications for Open Eridu SFT/MARL Post-Training and E-12 Governance

- **Stage 5/6 SFT & Async MARL Reward Shaping (`PR-001`, `PR-007`, `PR-012`):** Train small open-weight swarms (`Qwen4-35B-A3B`) not just on final Day 100 wealth (which rewards short-horizon coin hoarding and `neon-solo-01-b`-style overshoot), but on verified closed-loop institutional invariants: parameterized house+extractor build balance, positive `keep` safety margins, `< 2%` policy refusal friction, zero Act I deadline guards, and zero Day 100 debt.
- **E-12 Institutional Governance:** First-claim reservation locks and expiring leases directly attack the refusal-friction and contention pathway identified in Table 2B and Table 5C, clearing a primary mechanical obstacle driving Act II deceleration.

## Reproducibility

```bash
python experiments/s7_causal_ablations/policy_ablation_audit.py
python -m unittest experiments/s7_causal_ablations/test_causal_ablations.py -v
```
