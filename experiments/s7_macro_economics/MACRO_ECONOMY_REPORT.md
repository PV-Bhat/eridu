# Macroeconomic Inequality, Sectoral Specialization, and Trade Velocity Across 151 Multi-Agent Civilizations

**Empirical Audit of Project ERiDU Multi-Agent Economies (`N = 2, 3, 5, 10, 20`) Across Act I (Days 1 to 100) and Act II Autonomous Continuations (Days 100 to 400)**

*Data Source: Exhaustive read-only scan of all `247` archived `Eridu-e11/runs/*/run.sqlite` journals and `Eridu-e11/docs/eridu-v11-corpus.json`, yielding `151` complete multi-agent civilizations (`135` with verified Act II continuations; `88/88` frozen `v11` multi-agent corpus runs matched with zero score discrepancies, zero ledger reconstruction error, and zero trade-balance error).*

---

## Executive Summary

Classical trade theory predicts that economies with sharp division of labor (high sectoral specialization) and concentrated capital accumulation should outproduce symmetric generalist economies. Project ERiDU (`docs/economy-spec.md`) explicitly embeds increasing returns to building level, multi-chain house demands, and tight daily action budgets so specialization *can* pay in principle. Yet when we audit every single resource flow across all **151 complete multi-agent civilizations** (`N in {2, 3, 5, 10, 20}`), the empirical macroeconomy overturns the naive classical hypothesis and reveals a sharper institutional law:

1. **Globally, Egalitarian Generalist cities decisively outperform Specialized Unequal cities.** Classifying all 151 civilizations into 2x2 quadrants using within-`N` medians of the Krugman sectoral specialization index (`krugman_spec`) and finite-sample normalized Day 100 wealth Gini (`wealth_gini_norm_d100`):
   - **Egalitarian & Generalist (`n = 50`)** cities achieve a median Day 100 score of **`176,206`** (**`35,756` per agent**) and a median Act II compounding multiple of **`9.31x`** (mean `15.58x`, peak **`189.33x`**).
   - **Specialized & Unequal (`n = 51`)** cities achieve a median Day 100 score of **`30,739`** (**`5,110` per agent**, a **7.0x deficit**) and a median Act II multiple of **`4.95x`** (mean `8.86x`).
   - Two-sided Mann-Whitney U confirms large, highly significant advantages for Egalitarian Generalists on both Day 100 per-agent wealth (**Cliff's delta = `-0.6533`, `p < 1e-6`**) and Act II compounding (**Cliff's delta = `-0.5244`, `p = 2.2e-5`**). Identical conclusions hold under normalized cross-agent sector HHI (`sector_hhi_norm`, delta `-0.6669`, `p < 1e-6`), within-agent HHI (`agent_hhi_mean`, delta `-0.8282`, `p < 1e-6`), production Gini (`prod_gini_norm_cum`, delta `-0.6482`, `p < 1e-6`), and on the frozen 88-run `docs/eridu-v11-corpus.json` multi-agent cohort (`p = 0.0016`).
2. **Balanced macro-sector diversity and impersonal public-listing markets are the true growth engines.**
   - Across all 151 cities, city-wide 10-good concentration (`city_good_hhi`) is the strongest negative predictor of both Day 100 per-agent output (**`rho = -0.9325`**, within-`(N, Family)` partial **`rho = -0.7045`, `p < 1e-6`**) and Act II compounding (**`rho = -0.7981`**, within-`(N, Family)` **`rho = -0.3958`, `p = 2e-6`**). Missing chains starve Level 4 housing and construction expansion regardless of how specialized individual agents become.
   - **Market-listing share (`take` from public listings vs direct bilateral `give`)** is the strongest institutional predictor of economic scaling: **`rho = +0.7260` (`p < 1e-6`)** with Day 100 score, **`+0.6740`** controlling for `N`, and **`+0.3074` (`p = 0.00026`)** even controlling simultaneously for both `N` and model family (Act II multiple partial **`+0.2629`, `p = 0.0036`**). All **`10/10`** accelerating multi-agent cities run near-pure public-listing exchanges (**median `99.6%` market share**, **`76.2%` automated policy trade**, and **6.0x higher trade-to-output velocity**: `13.10%` of GDP vs `2.17%` in linear cities).
   - As city size scales from `N = 2` to `N = 20`, median market share jumps **6.2x** from **`13.3%`** (`86.7%` direct `give`) to **`82.7%`**, while cross-agent sectoral concentration (`sector_hhi_norm`) collapses from **`0.135`** to **`0.016`**. Large AI societies succeed by replacing fragile bilateral hand-offs with impersonal asynchronous listing markets and replicated full-stack producers.
3. **Model families occupy four sharply different macroeconomic regimes (creating a cross-lab Simpson's reversal).**
   - **OpenAI (`n = 33`, median `66,609/agent`, `13.01x` Act II, `98.4%` market share):** The *only* family where **Specialized & Unequal cities thrive** (`5/11` accelerating, median `17.65x` Act II, within-`N` wealth Gini `rho = +0.3411`), because `GPT-6.2 Astra` backs sharp specialization (`Krugman` up to `0.364`) with **`98%+` public-listing liquidity** and massive trade velocity (`15.6%` to `33.6%` of GDP). Inside OpenAI, market share alone correlates **`rho = +0.9032`** (within-`N` Day 100) and **`+0.9088`** (within-`N` Act II) with performance.
   - **Google (`n = 62`, median `20,839/agent`, `8.22x` Act II, `68.5%` market share, `62/62` Market monuments):** Pure **Egalitarian Generalist dominance**. Wealth inequality strongly hurts performance (`wealth_gini_norm_d100` within-`N` **`rho = -0.4221`, `p = 0.00063`**; Act II **`-0.3521`, `p = 0.0058`**), and Egalitarian Generalists beat Specialized Unequal Google cities by **2.65x** per agent (`40,808` vs `15,411`, `p = 0.00020`).
   - **Anthropic (`n = 42`, median `4,179/agent`, `4.63x` Act II, `34.2%` market share):** The **Direct-Delivery Division-of-Labor Trap**. Anthropic relies heavily on bilateral `give` (`65.8%`) and manual trade (`70.6%`), generating the highest wealth inequality (`wGini* = 0.337`) and highest specialization (`sHHI* = 0.123`, `Krugman = 0.216`) in the corpus. *Within Anthropic itself*, higher production inequality (`prod_gini_norm_cum`: **`rho = +0.4471`, `p = 0.0030`**) and specialization (`krugman_spec` within-`N`: **`rho = +0.3838`, `p = 0.0121`**) correlate *positively* with score because carry agents rescue otherwise stalled peers, yet the entire manual direct-delivery paradigm caps out **15.9x below OpenAI** and produces **`0/30`** Act II accelerations.
   - **Thinking Machines (`n = 14`, median `565/agent`, `3.50x` Act II, `0/14` Market monuments, `0.0%` policy trade):** Autarkic bread-trapped stagnation (`city_good_hhi = 0.261`, `velGDP = 0.09%`).
   - **xAI (`n = 0` archived runs):** Exhaustive scan of all `247` `runs/*/run.sqlite` journals and `docs/eridu-v11-corpus.json` confirms **zero archived xAI/Grok runs** exist in `Eridu-e11`; Thinking Machines (`Inkling 2 Small`, `Inkling 2 Mini`) is the fourth archived model family.

---

## 1. Archive Coverage, Data Integrity, and Definitions

Every statistic in this report is computed directly by [`macro_economy_audit.py`](macro_economy_audit.py) (pure Python standard library, zero external ML/stats packages) from read-only SQLite journals (`file:...?mode=ro`) and saved verbatim to [`macro_stats.json`](macro_stats.json).

### 1.1 Archive Coverage & Exact Conservation Proof

| Integrity Check | Measured Value | Notes |
| :--- | ---: | :--- |
| Total `runs/*/run.sqlite` scanned | `247` | Includes solo (`N=1`), incomplete (`round < 100`), and multi-agent runs |
| Complete multi-agent runs (`N in {2, 3, 5, 10, 20}`, `round >= 100`) | **`151`** | `N=2: 22`, `N=3: 31`, `N=5: 36`, `N=10: 34`, `N=20: 28` |
| Multi-agent runs with verified Act II continuation (`machine_only.json`) | **`135`** | `10` Accelerating, `97` Linear, `26` Decelerating, `2` Stalled |
| `docs/eridu-v11-corpus.json` multi-agent runs matched | **`88 / 88`** | Plus `10` solo (`N=1`) runs = `98/98` full v11 corpus alignment |
| Day 100 score mismatches vs `docs/eridu-v11-corpus.json` | **`0`** | 100% integer parity across all 88 multi-agent corpus entries |
| Act II afterlife mismatches vs `docs/eridu-v11-corpus.json` | **`0`** | 100% parity on `d100Score` and `lastScore` across all 76 v11 continuations |
| Max daily seat-wealth reconstruction error vs SQLite `head.state` | **`0` coin** | Exact integer conservation across all `1,150+` seats in all `151` cities |
| Max inter-agent trade outflow/inflow unit imbalance (`take` + `give`) | **`0` units** | Exact conservation between negative source legs and positive recipient legs |
| Archived `xAI` runs in `Eridu-e11/runs/` or `eridu-v11-corpus.json` | **`0`** | Four archived families: OpenAI (`33`), Google (`62`), Anthropic (`42`), Thinking Machines (`14`) |

### 1.2 Exact Macroeconomic Definitions

All indices are mathematically guaranteed to lie in **`[0, 1]`** (verified by unit and full-archive tests in [`test_macro_economy.py`](test_macro_economy.py)):

- **10 Tradable Goods & Frozen Reference Prices (`eridu/rules.py`):** Raw (`grain: 1`, `flax: 1`, `timber: 1`, `clay: 1`), Processed (`bread: 3`, `cloth: 3`, `bricks: 3`, `furniture: 3`, `wine: 6`), Money (`coin: 1`).
- **Per-Agent Daily Wealth Conservation (`Days 1..100`):** Starting from canonical Day 0 seat wealth (`147` coin-equivalent per seat), each day's net wealth delta sums every `resource_flow` valued at reference price excluding wealth-neutral capital conversions (`cost`, `escrow_in`, `escrow_out`), minus `book_value` of demolished buildings. Reconstructed Day 100 per-seat wealth matches `head.state` to **`0` integer error** on all 151 cities.
- **Wealth & Production Gini (`G` and finite-sample normalized `G*`):**
  - Raw Gini: $G(x) = \frac{\sum_{i=1}^N (2i - N - 1) x_{(i)}}{N \sum_{i=1}^N x_i} \in [0, (N-1)/N] \subset [0, 1]$ (with negative net wealth clamped at `0`).
  - Finite-sample normalized Gini (Deltas, 2003): $G^* = \frac{N}{N-1} G \in [0, 1]$, removing mechanical `N` ceilings so `N=2` (`max G = 0.50`) and `N=20` (`max G = 0.95`) are directly comparable.
  - Production values each seat's daily/cumulative gross output across all 10 goods (`production` flows for 9 physical goods times reference price, plus primary `coin` generation from `tax`, `payout`, and `sale`, excluding redistributive `give`/`take`).
- **Four Complementary Specialization & HHI Indices across the 10 Goods:**
  1. **Within-Agent Sectoral HHI (`agent_hhi_mean`):** Mean over seats of $\sum_{g=1}^{10} (Y_{i,g}/Y_i)^2 \in [0.1, 1.0]$. High when individual agents concentrate in few goods.
  2. **Cross-Agent Sectoral Concentration HHI (`sector_hhi_weighted` and $N$-normalized `sector_hhi_norm`):** For each active good $g$, $\text{HHI}_g = \sum_{i=1}^N (Y_{i,g}/Y_g)^2 \in [1/N, 1]$, normalized via $\text{HHI}_g^* = (\text{HHI}_g - 1/N)/(1 - 1/N) \in [0, 1]$, and output-weighted across active goods. Measures true inter-agent monopoly/division of labor per good.
  3. **City-Wide Macro Concentration HHI (`city_good_hhi`):** $\sum_{g=1}^{10} (Y_g/Y)^2 \in [0.1, 1.0]$. Measures whether the *city as a whole* is stuck in 1 to 2 goods (e.g., bread + coin) versus balanced 10-good production.
  4. **Krugman Specialization Index (`krugman_spec`):** $\frac{1}{2N} \sum_{i=1}^N \sum_{g=1}^{10} |s_{i,g} - s_{\text{city},g}| \in [0, 1]$. Measures pure dissimilarity between each agent's output basket and the city average, cleanly separating inter-agent division of labor from city-wide under-diversification.
- **Trade Velocity & Exchange Institution:**
  - **Market Trade (`take`)** vs **Direct Delivery (`give`, including policy `fill`)**, counted strictly on positive recipient legs (`qty > 0`).
  - **Market Share:** `market_value / (market_value + direct_value) in [0, 1]`.
  - **Policy Trade Share:** share of trade value executed automatically in `phase == "policies"` vs manual `phase == "actions"`.
  - **Trade-to-Output Velocity (`trade_velocity_gdp`):** `total_trade_value / gross_output_total`.
  - **Daily Wealth Turnover Velocity (`trade_velocity_wealth_daily_mean`):** 100-day mean of `day_trade_value / day_total_seat_wealth`.

---

## 2. Core Hypothesis Test: Specialized Unequal vs. Egalitarian Generalist Cities

### 2.1 Primary 2x2 Quadrant Test Across All 151 Civilizations

Each city is assigned to one of four macroeconomic archetypes using the **within-`N` median** of sectoral division of labor (`krugman_spec`) and normalized Day 100 wealth inequality (`wealth_gini_norm_d100`), guaranteeing exact balance across city sizes `N in {2, 3, 5, 10, 20}`:

| Archetype Quadrant (`Krugman x Wealth Gini*`, within-`N` medians) | Cities (`Act II`) | Accelerating (`Rate`) | Median Day 100 Score | Median Score / Agent | Median Act II Multiple | Median Trade / GDP | Median Market Share | Family Mix (OAI / Goo / Ant / TM) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| **Egalitarian & Generalist** (Low Spec, Low Ineq) | **50** (48) | 4 (8.3%) | **176,206** | **35,756** | **9.31x** | 2.69% | **81.7%** | 13 / 34 / 1 / 2 |
| **Generalist & Unequal** (Low Spec, High Ineq) | 25 (21) | 1 (4.8%) | 149,796 | 17,913 | 7.74x | 1.43% | 78.8% | 5 / 15 / 5 / 0 |
| **Specialized & Unequal** (High Spec, High Ineq) | **51** (41) | 4 (9.8%) | **30,739** | **5,110** | **4.95x** | 2.17% | **49.6%** | 8 / 7 / 32 / 4 |
| **Specialized & Egalitarian** (High Spec, Low Ineq) | 25 (25) | 1 (4.0%) | 24,522 | 4,527 | 4.46x | 4.19% | 36.7% | 7 / 6 / 4 / 8 |

**Exact Two-Sided Mann-Whitney U Pairwise Comparisons (`Krugman x Wealth Gini*`):**

| Pairwise Contrast (Group A vs Group B) | Outcome | Cliff's Delta | Two-Sided `p` | Interpretation |
| :--- | :--- | ---: | ---: | :--- |
| Specialized & Unequal vs **Egalitarian & Generalist** | Day 100 Score | `-0.6180` | `< 1e-6` | Egalitarian Generalists strongly win (`5.7x` median) |
| Specialized & Unequal vs **Egalitarian & Generalist** | Day 100 Score / Agent | **`-0.6533`** | **`< 1e-6`** | Egalitarian Generalists win **`7.0x`** per agent |
| Specialized & Unequal vs **Egalitarian & Generalist** | Act II Multiple | **`-0.5244`** | **`0.000022`** | Egalitarian Generalists compound **`1.88x`** faster |
| Specialized & Egalitarian vs **Egalitarian & Generalist** | Day 100 Score / Agent | `-0.6992` | `0.000001` | Specialization hurts even when wealth is equal |
| Generalist & Unequal vs **Egalitarian & Generalist** | Day 100 Score / Agent | `-0.3504` | `0.014060` | Inequality adds a secondary drag among generalists |
| Specialized & Egalitarian vs Specialized & Unequal | Day 100 Score / Agent | `-0.1122` | `0.432476` | No significant inequality gap among specialists |

**Robustness Across Alternative Axis Definitions & Frozen Corpus:**

| Sensitivity Specification | Cohort (`n`) | SU Median Score/N | EG Median Score/N | Cliff's Delta (Score/N) | `p` (Score/N) | Cliff's Delta (Act II) | `p` (Act II) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Primary (`krugman_spec` x `wealth_gini_norm_d100`) | All (`151`) | 5,110 | 35,756 | `-0.6533` | `< 1e-6` | `-0.5244` | `0.000022` |
| Sector HHI (`sector_hhi_norm` x `wealth_gini_norm_d100`) | All (`151`) | 5,529 | 35,130 | `-0.6669` | `< 1e-6` | `-0.5647` | `0.000003` |
| Within-Agent HHI (`agent_hhi_mean` x `wealth_gini_norm_d100`) | All (`151`) | 4,945 | 35,756 | `-0.8282` | `< 1e-6` | `-0.6506` | `< 1e-6` |
| Production Gini (`krugman_spec` x `prod_gini_norm_cum`) | All (`151`) | 5,878 | 35,130 | `-0.6482` | `< 1e-6` | `-0.5287` | `0.000016` |
| Frozen `eridu-v11-corpus.json` (`krugman_spec` x `wealth_gini_norm_d100`) | v11 (`88`) | 5,718 | 35,130 | `-0.5007` | `0.001641` | `-0.1547` | `0.398883` |

*Key Diagnostic:* On the frozen 88-run `v11` corpus, Egalitarian Generalists still outperform Specialized Unequal cities by **6.1x** on Day 100 score/agent (`p = 0.0016`), while the Act II multiple gap narrows (`6.17x` vs `7.88x`, `p = 0.40`) specifically because `4` of the `7` accelerating `v11` runs are high-velocity `GPT-6.2 Astra` specialized market hubs (Section 4).

---

## 3. Comprehensive Rank Correlations: Raw, Within-`N`, and Controlled Within-`(N, Family)`

To isolate true economic mechanisms from team-size (`N`) and model-capability confounding, we report three levels of Spearman rank correlation across all 151 multi-agent runs (all `p`-values verified by both exact Student-t and 1,000-shuffle permutation tests):

| Macroeconomic Predictor | Raw `rho` (Score) | Raw `rho` (Score/N) | Raw `rho` (Act II Mult) | Within-`N` Partial (Score) | Within-`N` Partial (Act II) | Within-`(N, Family)` Partial (Score) | Within-`(N, Family)` Partial (Act II) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **`city_good_hhi`** (macro concentration) | `-0.7967***` | **`-0.9325***`** | **`-0.7981***`** | **`-0.9214***`** | **`-0.7949***`** | **`-0.7045***`** | **`-0.3958***`** |
| **`agent_hhi_weighted`** (agent HHI) | `-0.7520***` | `-0.8755***` | `-0.7477***` | `-0.8557***` | `-0.7262***` | **`-0.6984***`** | **`-0.3131***`** |
| **`agent_hhi_mean`** (mean agent HHI) | `-0.7435***` | `-0.8721***` | `-0.7424***` | `-0.8489***` | `-0.7157***` | **`-0.6459***`** | **`-0.2982***`** |
| **`late_sector_hhi_norm`** (Days 76-100) | `-0.6702***` | `-0.4598***` | `-0.4174***` | `-0.5994***` | `-0.5425***` | **`-0.2369**`** | `-0.1511` |
| **`sector_hhi_norm`** (division of labor) | `-0.6315***` | `-0.3871***` | `-0.3533***` | `-0.5516***` | `-0.4951***` | **`-0.2304**`** | `-0.1227` |
| **`krugman_spec`** (basket dissimilarity) | `-0.4462***` | `-0.5469***` | `-0.4819***` | `-0.5105***` | `-0.4512***` | **`-0.1646*`** | `-0.0833` |
| **`wealth_gini_norm_d100`** (Day 100 Gini*) | `-0.1676*` | `-0.2087*` | `-0.1356` | `-0.2222**` | `-0.1595` | `-0.0602` | `-0.0211` |
| **`prod_gini_norm_cum`** (100d prod Gini*) | `-0.2152**` | `-0.2422**` | `-0.1934*` | `-0.2681***` | `-0.2219**` | `-0.0414` | `+0.0115` |
| **`prod_gini_daily_mean`** (daily prod Gini) | `-0.1664*` | `-0.4972***` | `-0.4198***` | `-0.5380***` | `-0.4911***` | **`-0.2585**`** | **`-0.1870*`** |
| **`trade_value_per_agent_day`** | `+0.7699***` | `+0.8421***` | `+0.7500***` | `+0.8357***` | `+0.7635***` | **`+0.6288***`** | **`+0.4666***`** |
| **`trade_velocity_wealth_daily_mean`** | `+0.5456***` | `+0.6364***` | `+0.5696***` | `+0.6409***` | `+0.5870***` | **`+0.4288***`** | **`+0.3401***`** |
| **`trade_velocity_gdp`** (Trade / Output) | `+0.2481**` | `+0.2414**` | `+0.2267**` | `+0.2630**` | `+0.2456**` | **`+0.1651*`** | **`+0.1790*`** |
| **`market_share_value`** (`take` share) | **`+0.7260***`** | `+0.5632***` | `+0.5522***` | **`+0.6740***`** | **`+0.6358***`** | **`+0.3074***`** | **`+0.2629**`** |
| **`direct_share_value`** (`give` share) | **`-0.7260***`** | `-0.5632***` | `-0.5522***` | **`-0.6740***`** | **`-0.6358***`** | **`-0.3074***`** | **`-0.2629**`** |
| **`policy_trade_share_value`** (automated) | `+0.4931***` | `+0.5630***` | `+0.6366***` | `+0.5522***` | **`+0.6428***`** | **`+0.2335**`** | **`+0.3976***`** |

*Significance markers (two-sided Student-t, corroborated by permutation p-values): `* p < 0.05`, `** p < 0.01`, `*** p < 0.001`. Within-`(N, Family)` partial correlations pool centered rank percentiles across all 18 `(N, Family)` strata with `n >= 3` (`n = 149` for Act I; `n = 133` for Act II; `n = 137 / 121` for trade-active market/policy shares across 15 strata).*

### 3.1 What Survives Controlling for Both City Size and Model Family?

The rightmost two columns of the table above separate genuine structural economics from lab-capability artifacts:

1. **Daily production inequality (`prod_gini_daily_mean`) remains significantly negative (`-0.2585`, `p = 0.0015`; Act II `-0.1870`, `p = 0.031`)**, whereas cumulative Day 100 wealth Gini drops to near zero (`-0.0602`, `p = 0.47`) once family is controlled. Why? Because OpenAI (`+0.341`), Anthropic (`+0.141`), and Google (`-0.422`) have **opposite signs** on wealth inequality that cancel when pooled!
2. **Specialization remains negative even within `(N, Family)`**: `sector_hhi_norm` (`-0.2304`, `p = 0.0047`) and `krugman_spec` (`-0.1646`, `p = 0.0448`) still predict lower Day 100 wealth when holding both `N` and model family fixed.
3. **Every trade-liquidity and market-institution metric remains robustly POSITIVE within `(N, Family)`**:
   - Daily wealth trade velocity (`+0.4288` Act I, `+0.3401` Act II, both `p < 0.0001`),
   - Market listing share (`+0.3074` Act I, `+0.2629` Act II, both `p < 0.004`),
   - Automated policy trade share (`+0.2335` Act I, **`+0.3976` Act II, `p = 6e-6`**; plus Act II acceleration ratio `+0.2192`, `p = 0.0166`).

---

## 4. Model Family Divergence: OpenAI vs. Google vs. Anthropic vs. Thinking Machines (and xAI Audit)

### 4.1 Cross-Family Macroeconomic Scorecard

| Model Family | Runs (`Act II`) | Market Built | Median Score / Agent | Median Act II Mult | Median Wealth Gini (`Norm*`) | Median Prod Gini | Median Agent HHI | Median Sector HHI* | Median City HHI | Median Krugman | Median Trade/GDP | Median Market Share | Median Policy Trade |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **OpenAI** | 33 (31) | 28/33 (85%) | **66,609** | **13.01x** | 0.168 (0.186) | 0.139 | **0.146** | 0.067 | **0.128** | 0.134 | **5.88%** | **98.4%** | **57.6%** |
| **Google** | 62 (60) | **62/62 (100%)** | 20,839 | 8.22x | **0.143 (0.167)** | 0.140 | 0.155 | **0.032** | 0.143 | **0.103** | 2.50% | 68.5% | 47.7% |
| **Anthropic** | 42 (30) | 26/42 (62%) | 4,179 | 4.63x | **0.239 (0.337)** | **0.206** | 0.243 | **0.123** | 0.204 | **0.216** | 1.85% | 34.2% | 29.4% |
| **Thinking Machines** | 14 (14) | 0/14 (0%) | 565 | 3.50x | 0.129 (0.157) | 0.174 | 0.295 | 0.095 | 0.261 | 0.214 | 0.09% | 28.9% | 0.0% |
| **xAI** | **0** (0) | N/A | N/A | N/A | N/A | N/A | N/A | N/A | N/A | N/A | N/A | N/A | N/A |

*xAI Coverage Note:* Scanning all `247` `runs/*/run.sqlite` databases and `docs/eridu-v11-corpus.json` verifies zero xAI/Grok runs exist in the repository archive. Future evaluations incorporating xAI models can plug directly into `macro_economy_audit.py` (which already canonicalizes `grok`/`xai` identifiers).

### 4.2 Within-Family Correlations: Opposite Macroeconomic Laws Across Labs

Holding city size `N` constant within each lab reveals **three completely different internal economic laws** among the frontier labs:

| Model Family | `wealth_gini_norm` (Within-`N` Score / Act II) | `prod_gini_norm` (Within-`N` Score / Act II) | `krugman_spec` (Within-`N` Score / Act II) | `city_good_hhi` (Within-`N` Score / Act II) | `market_share` (Within-`N` Score / Act II) | `policy_trade_share` (Within-`N` Score / Act II) | Quadrant Contrast: SU vs EG (Score/N Delta, `p`) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **OpenAI** (`n=33`) | **`+0.341`** / `+0.310` | `+0.170` / `+0.243` | `-0.334` / `-0.145` | `-0.303` / **`-0.470**`** | **`+0.903***`** / **`+0.909***`** | **`+0.618***`** / **`+0.799***`** | `-0.278` (`p = 0.30`, tie; SU leads Act II `17.65x` vs `13.44x`) |
| **Google** (`n=62`) | **`-0.422***`** / **`-0.352**`** | **`-0.377**`** / `-0.197` | **`-0.374**`** / `-0.151` | **`-0.842***`** / **`-0.525***`** | `+0.101` / `+0.047` | **`+0.340**`** / **`+0.429***`** | **`-0.728***`** (`p = 0.00020`; EG `2.65x` higher) |
| **Anthropic** (`n=42`) | `+0.141` / `+0.307` | **`+0.447**`** / `+0.222` | **`+0.384*`** / `+0.140` | **`-0.875***`** / `-0.303` | `+0.193` / `-0.033` | `-0.197` / `-0.113` | **`+0.503*`** (`p = 0.033`; SU beats EG `1.83x`) |
| **Thinking Machines** (`n=14`) | `-0.133` / `-0.067` | **`-0.667*`** / `-0.067` | **`-0.667*`** / `-0.067` | `-0.467` / `+0.267` | N/A | N/A | `-0.375` (`p = 0.47`; all stagnant) |

**Economic Mechanism Explaining the Three-Way Family Split:**

1. **OpenAI (`GPT-6.2 Astra`, `GPT-6.3 Astra`, `GPT-6.2 Sol`, `GPT-6.1 Terra`) -- Two High-Performance Market Equilibria:**
   - Inside OpenAI, **market-listing dominance (`market_share_value`) accounts for nearly the entire rank ordering** (`rho = +0.9032` Day 100, `+0.9088` Act II, both `p < 1e-6`).
   - Once public listings carry `>98%` of trade, OpenAI succeeds through *two* viable structures:
     - *High-velocity specialized hubs* (`GPT-6.2 Astra` at `N=3, 5, 10`: e.g., `astra-castle-n10-01` with `Krugman = 0.364`, `wGini* = 0.542`, `trade/GDP = 33.63%`, `market = 99.4%`, accelerating `26.61x`; `astra-castle-n10-02` with `wGini* = 0.391`, `trade/GDP = 23.18%`, `market = 99.98%`, accelerating `55.65x`). OpenAI's Specialized & Unequal quadrant (`n = 12`) posts a **`17.65x`** median Act II multiple with **`5/11` accelerating**.
     - *Egalitarian full-stack megacities* (`GPT-6.3 Astra`, `GPT-6.2 Astra` at `N=20` and `N=3` seed 2, `GPT-6.2 Sol`): `astra63-contrib-n10-01` (`35.00M` score, `wGini* = 0.147`, `sHHI* = 0.009`, `market = 99.98%`), `astra-castle-n3-02` (`189.33x` peak Act II, `wGini* = 0.140`, `sHHI* = 0.011`, `market = 99.99%`), and `astra-castle-n20-02` (`77.07x` Act II, `wGini* = 0.177`, `sHHI* = 0.007`, `market = 99.54%`).
   - By contrast, `GPT-6.1 Terra` (`n = 8`, median `4,727/agent`, `4.48x` Act II, `Krugman = 0.258`, `market = 71.7%`) exhibits brittle specialization without high-reliability policy loops, dragging OpenAI's Specialized & Egalitarian cell down to `8,109/agent`.
2. **Google (`Gemini 4 Neon`, `Gemini 4 Hydrogen`, `Gemini Helium`) -- Egalitarian Industrial Replication:**
   - Every single Google multi-agent run (`62/62`, `100%`) completes the Market monument, yet Google cities show the **lowest cross-agent specialization (`sHHI* = 0.032`, `Krugman = 0.103`)** and **lowest frontier wealth inequality (`wGini* = 0.167`, with `Gemini 4 Neon` at just `0.115`)**.
   - Within Google, inequality reflects *execution breakdown* (specific seats falling behind on housing/brick loops) rather than deliberate division of labor. Hence Egalitarian Generalists earn **`40,808/agent` (`10.73x` Act II)** vs **`15,411/agent` (`7.74x` Act II)** for Specialized Unequal Google cities (`Cliff's delta = -0.7284`, `p = 0.00020`).
3. **Anthropic (`Claude Fable 5.2`, `Claude Opus 5.5`) -- Bilateral Gift-Economy Fragility:**
   - Anthropic is the mirror image of OpenAI: **`65.8%` of trade value moves via direct `give` deliveries** rather than public listings (`34.2%` market share), and `70.6%` is manual rather than automated policy trade.
   - Because direct `give` requires explicit partner targeting and live wakes, asymmetric role-playing emerges: a subset of agents produce clay/bricks/cloth/furniture while peers lag behind, producing the highest Day 100 inequality (`wGini* = 0.337`) and highest specialization (`sHHI* = 0.123`, `Krugman = 0.216`) in the corpus. Within Anthropic, cities with stronger carry specialists outperform uniformly weak generalists (`5,110/agent` vs `2,794/agent`, `p = 0.033`), creating a classic **Simpson's reversal** relative to the global archive. Yet because manual direct delivery fails to scale and stops running when minds shut off at Day 100, Anthropic records **`0/30` Act II accelerations**.

### 4.3 Per-Model Macroeconomic Leaderboard (All 11 Archived Multi-Agent Models)

| Model | Family | Runs (`Act II`) | Median Score | Median Score / Agent | Median Act II Mult | `wGini*` | `pGini*` | `sHHI*` | `Krugman` | `city_good_hhi` | Trade / GDP | Market Share |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **GPT-6.3 Astra** | OpenAI | 1 (0) | 35,002,260 | 3,500,226 | N/A | 0.147 | 0.114 | 0.009 | 0.082 | 0.157 | 1.74% | 99.98% |
| **GPT-6.2 Astra** | OpenAI | 11 (10) | 989,621 | 197,924 | **37.40x** | 0.345 | 0.268 | 0.079 | 0.198 | 0.132 | **15.56%** | **99.94%** |
| **GPT-6.2 Sol** | OpenAI | 13 (13) | 324,946 | 64,989 | 12.35x | 0.146 | 0.136 | 0.020 | 0.081 | **0.124** | 0.96% | 97.87% |
| **Gemini 4 Neon** | Google | 24 (24) | 171,956 | 40,808 | 11.15x | **0.115** | **0.115** | 0.031 | 0.094 | 0.134 | 3.56% | 63.56% |
| **Gemini Helium** | Google | 2 (0) | 39,748 | 19,874 | N/A | 0.381 | 0.349 | 0.160 | 0.063 | 0.154 | 1.42% | 28.44% |
| **Gemini 4 Hydrogen** | Google | 36 (36) | 122,711 | 15,822 | 7.74x | 0.209 | 0.203 | 0.028 | 0.112 | 0.148 | 1.99% | 76.20% |
| **Claude Fable 5.2** | Anthropic | 12 (6) | 51,504 | 9,521 | 4.98x | 0.348 | 0.312 | 0.150 | 0.238 | 0.165 | 1.72% | 38.74% |
| **GPT-6.1 Terra** | OpenAI | 8 (8) | 42,744 | 4,727 | 4.48x | 0.194 | 0.176 | 0.110 | 0.258 | 0.216 | 7.39% | 71.71% |
| **Claude Opus 5.5** | Anthropic | 30 (24) | 17,536 | 2,908 | 4.28x | 0.330 | 0.254 | 0.121 | 0.208 | 0.217 | 1.85% | 33.88% |
| **Inkling 2 Small** | Thinking Machines | 6 (6) | 4,831 | 881 | 3.47x | 0.151 | 0.166 | 0.095 | 0.192 | 0.244 | 3.05% | 27.91% |
| **Inkling 2 Mini** | Thinking Machines | 8 (8) | 3,882 | 542 | 3.50x | 0.161 | 0.258 | 0.128 | 0.254 | 0.302 | 0.00% | 100.0%* |

*\*Only 1 of 8 `Inkling 2 Mini` runs had non-zero trade (`inkling-castle-n20-02`, 4 small market takes).*

---

## 5. City-Size Scaling (`N = 2` to `N = 20`) and Act II Regime Anatomy

### 5.1 Macroeconomic Phase Transition Across Team Size `N`

| City Size `N` | Runs (`Act II`) | Median Score | Median Score / Agent | Median `wGini` (`Norm*`) | Median `sHHI` (`Norm*`) | Median `Krugman` | Median Trade/GDP | Median Market Share | `rho(wGini, Score)` | `rho(Krugman, Score)` | `rho(sHHI*, Score)` | `rho(MarketSh, Score)` |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **`N = 2`** | 22 (19) | 37,978 | 18,989 | 0.146 (0.292) | 0.568 (0.135) | 0.089 | 2.08% | **13.3%** | `-0.183` | `-0.128` | `-0.225` | `+0.588` |
| **`N = 3`** | 31 (27) | 28,224 | 9,408 | 0.127 (0.191) | 0.429 (0.144) | 0.175 | 3.49% | **52.7%** | `-0.167` | `-0.350` | `-0.340` | `+0.600` |
| **`N = 5`** | 36 (35) | 87,258 | 17,452 | 0.195 (0.244) | 0.282 (0.102) | 0.161 | 2.82% | **57.1%** | `-0.288` | `-0.598` | `-0.690` | `+0.795` |
| **`N = 10`** | 34 (29) | 146,960 | 14,696 | 0.175 (0.195) | 0.140 (0.044) | 0.178 | 2.18% | **75.6%** | `-0.065` | `-0.520` | `-0.592` | `+0.673` |
| **`N = 20`** | 28 (25) | 309,346 | 15,467 | 0.196 (0.207) | 0.065 (**0.016**) | 0.124 | 2.49% | **82.7%** | **`-0.440`** | **`-0.865`** | **`-0.813`** | **`+0.650`** |

Two striking scaling laws jump off this table:
- **Impersonal Market Transition:** Bilateral `give` dominates at `N = 2` (`86.7%` direct vs `13.3%` market), flips at `N = 3` (`52.7%` market), and becomes overwhelmingly public-listing based at `N = 20` (`82.7%` market). At every single team size (`N = 2, 3, 5, 10, 20`), market share correlates between **`+0.588` and `+0.795`** with Day 100 score!
- **Intensifying Anti-Specialization Slope at Scale:** At `N = 2`, the correlation between `krugman_spec` and score is mild (`-0.128`). By `N = 20`, it plunges to **`-0.865`** (`sector_hhi_norm`: **`-0.813`**; `wealth_gini`: **`-0.440`**). Under Project ERiDU's constant-size partial-observability wake (`32 KB`, ~`30%` roster visibility at `N = 20`), tightly coupled cross-agent specialist chains suffer severe coordination loss at large `N` (mirroring the diminishing returns and coordination bottlenecks observed in ConstructionBench [`PR-008`] and Anthropic's internal scaling telemetry [`PR-004`]). Successful `N = 20` cities therefore converge on low-`sHHI*` (`0.004` to `0.008`) self-expanding generalists linked through a liquid public listing market.

### 5.2 Act II Regime Macroeconomic Signatures (`135` Multi-Agent Continuations)

| Act II Regime (Days 100 to 400) | Runs | Median Score | Median Score / Agent | Median Act II Mult | `wGini*` | `pGini*` | `city_good_hhi` | `Krugman` | Trade / GDP | Daily Wealth Turnover | Market Share | Policy Trade Share |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Accelerating** | 10 | **786,011** | **105,156** | **36.35x** | 0.254 | 0.264 | **0.127** | 0.180 | **13.10%** | **2.19%/day** | **99.6%** | **76.2%** |
| **Linear** | 97 | 60,262 | 13,609 | 7.59x | 0.207 | 0.195 | 0.153 | 0.134 | 2.17% | 0.32%/day | 60.1% | 42.3% |
| **Decelerating** | 26 | 81,388 | 15,973 | 5.34x | 0.169 | 0.174 | 0.145 | 0.151 | 3.56% | 0.57%/day | 62.3% | 47.6% |
| **Stalled** | 2 | 66,888 | 20,654 | 1.46x | 0.174 | 0.159 | 0.175 | 0.222 | 7.40% | 0.82%/day | 55.4% | 52.5% |

**Key Insight:** Accelerating cities are not defined by low or high inequality alone (`wGini*` spans `0.134` in `sol-castle-n20-01` and `0.140` in `astra-castle-n3-02` up to `0.542` in `astra-castle-n10-01`). They are uniquely separated by **automated market infrastructure**: **`99.6%` median market-listing share**, **`76.2%` automated policy trade share**, **`6.0x` trade-to-GDP velocity (`13.10%` vs `2.17%`)**, and **near-minimal macro imbalance (`city_good_hhi = 0.127`)**!

---

## 6. Ten-Good Sectoral Anatomy, Market Monument Effect, and Act I Inequality Dynamics

### 6.1 Per-Good Concentration (HHI) & Trade Share Across All 151 Cities

| Good | Ref Price | Active Cities | Median Raw HHI | Median Norm HHI* | Median City Output Share | Cumulative Trade Value (Coin) | Share of All Trade Value | Economic Role |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| **`bricks`** | 3 | 143 / 151 | **0.4303** | **0.2095** | 6.53% | **3,319,980** | **35.93%** | Dominant traded capital good & most monopolized sector |
| **`timber`** | 1 | 145 / 151 | 0.3362 | 0.0732 | 5.20% | **1,258,403** | **13.62%** | #2 traded construction input |
| **`wine`** | 6 | 119 / 151 | 0.2807 | 0.0441 | 11.19% | **1,163,310** | **12.59%** | High-value L4 housing / tavern / pilgrims good |
| **`furniture`** | 3 | 151 / 151 | 0.3217 | 0.0819 | 11.23% | 1,010,691 | 10.94% | L3/L4 housing + winery input |
| **`cloth`** | 3 | 151 / 151 | 0.2793 | 0.0786 | 8.02% | 965,694 | 10.45% | L2/L3/L4 housing + commissions |
| **`bread`** | 3 | 151 / 151 | 0.2145 | 0.0200 | 14.93% | 914,352 | 9.90% | Universal starting chain (low cross-agent HHI*) |
| **`clay`** | 1 | 145 / 151 | **0.3962** | **0.1874** | 2.34% | 347,276 | 3.76% | #2 most monopolized sector (brick feedstock) |
| **`grain`** | 1 | 151 / 151 | 0.2155 | 0.0192 | 7.61% | 136,402 | 1.48% | Universal starting raw input |
| **`coin`** | 1 | 151 / 151 | **0.2129** | **0.0149** | **25.03%** | 86,330 | **0.93%** | Primary revenue (taxes/sales/orders), rarely transferred directly |
| **`flax`** | 1 | 151 / 151 | 0.2799 | 0.0721 | 2.88% | 36,866 | 0.40% | Locally processed into cloth before trade |

**Two Structural Insights from the 10-Good Ledger:**
1. **The Brick-and-Timber Capital Exchange (`49.55%` of all trade):** Nearly half of all inter-agent trade value (`4,578,383` of `9,239,304` total coin-equivalent trade value across 151 cities) moves **bricks (`35.93%`)** and **timber (`13.62%`)**. Correspondingly, **`bricks` (`HHI* = 0.2095`)** and **`clay` (`HHI* = 0.1874`)** are **~10x more concentrated across agents** than `bread` (`0.0200`), `grain` (`0.0192`), or `coin` (`0.0149`). Because every agent starts with a farm and bakery, food production stays dispersed, whereas capital-goods extraction and firing naturally concentrate in dedicated kilns and brickmakers who supply the entire city's expansion.
2. **Real-Goods Clearinghouse, Not Monetary Redistribution:** Although `coin` represents a median `25.03%` of city gross revenue, `coin` accounts for just **`0.93%`** of inter-agent trade volume. Under shared team scoring (`docs/economy-spec.md`), internal trade operates as a real-goods clearinghouse via zero-price public listings (echoing Hayekian decentralized resource routing in Market-Based Post-Training [`PR-011`], without internal monetary rents).

### 6.2 Market Monument Natural Experiment (`116` Built vs `35` Unbuilt)

Completing the Market monument (median Day `37`, IQR `[31, 44]`) removes the 1-action cost of `give`, `take`, and `fill`:
- **Cross-sectional lift:** Cities with a Market monument (`n = 116`) sustain **1.68x higher cumulative trade-to-output velocity** (`2.64%` vs `1.57%` in the `35` cities without a Market; Mann-Whitney U Cliff's delta **`+0.2527`, `p = 0.0238`**).
- **Longitudinal wealth-ratio compression:** Inside the `116` Market cities, wealth-normalized daily turnover (`day_trade / day_wealth`) is higher *before* completion than *after* (`0.54%/day` pre-Market vs `0.32%/day` post-Market; median post/pre ratio `0.529`, increasing in only `23/116 = 19.8%` of cities). This happens because pre-Market bootstrap trade moves capital relative to a tiny early wealth base, whereas post-Market cities rapidly accumulate permanent buildings and local self-sufficient production loops, causing the wealth denominator to outpace daily inter-agent flow.

### 6.3 Act I Inequality Trajectories (Days 10 to 100)

| Cohort | Day 10 | Day 20 | Day 30 | Day 40 | Day 50 | Day 60 | Day 70 | Day 80 | Day 90 | Day 100 | Trajectory Pattern |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| **All Cities (`n=151`)** Wealth Gini | 0.0445 | 0.0898 | 0.1150 | 0.1312 | 0.1360 | 0.1406 | 0.1440 | 0.1557 | 0.1675 | 0.1715 | Steady divergence |
| **OpenAI (`n=33`)** Wealth Gini | 0.0679 | 0.0998 | 0.1161 | **0.1281** | 0.1229 | 0.1129 | **0.1102** | 0.1161 | 0.1397 | 0.1678 | **Early peak, mid-Act compression, late compounding lift** |
| **Google (`n=62`)** Wealth Gini | 0.0412 | 0.0897 | 0.1145 | 0.1320 | 0.1460 | 0.1488 | 0.1501 | 0.1438 | 0.1464 | **0.1427** | **Egalitarian plateau & slight late convergence** |
| **Anthropic (`n=42`)** Wealth Gini | 0.0453 | 0.0948 | 0.1320 | 0.1498 | 0.1712 | 0.1953 | 0.2159 | 0.2296 | 0.2385 | **0.2387** | **Monotonic runaway divergence** (Prod Gini -> `0.3112`) |
| **Thinking Machines (`n=14`)** Wealth Gini | 0.0378 | 0.0499 | 0.0734 | 0.0977 | 0.1140 | 0.1236 | 0.1300 | 0.1276 | 0.1325 | 0.1287 | Low-output flat stagnation (Prod Gini `0.3145`) |

OpenAI's distinctive **mid-Act inequality compression (`0.1281` on Day 40 down to `0.1102` on Day 70)** reflects a two-stage institutional buildout: early specialists bootstrap castle levels and monuments (Days 10 to 40), then automated market listings redistribute construction capital across all seats so trailing agents replicate full-stack compounding engines (Days 40 to 70), before exponential growth amplifies small lead differences in Days 80 to 100.

---

## 7. Exemplar Case Studies

| Exemplar City | Model (`N`) | Day 100 Score (`Score/N`) | Act II Mult (`Regime`) | `wGini*` | `sHHI*` | `Krugman` | Trade/GDP | Market Share | Macroeconomic Archetype |
| :--- | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :--- |
| `astra63-contrib-n10-01` | GPT-6.3 Astra (`10`) | **35,002,260** (`3.50M`) | N/A | 0.147 | **0.009** | 0.082 | 1.74% | **99.98%** | Peak egalitarian full-stack market megacity |
| `astra-castle-n3-02` | GPT-6.2 Astra (`3`) | 1,183,411 (`394.5k`) | **189.33x** (`accel`) | 0.140 | **0.011** | **0.052** | 10.64% | **99.99%** | Peak Act II compounding egalitarian market triad |
| `astra-castle-n20-02` | GPT-6.2 Astra (`20`) | 11,050,909 (`552.5k`) | **77.07x** (`accel`) | 0.177 | **0.007** | 0.062 | 6.47% | **99.54%** | Flagship N=20 egalitarian market accelerator |
| `astra-castle-n10-02` | GPT-6.2 Astra (`10`) | 2,559,026 (`255.9k`) | **55.65x** (`accel`) | 0.391 | 0.070 | 0.233 | **23.18%** | **99.98%** | High-velocity specialized unequal market hub |
| `astra-castle-n10-01` | GPT-6.2 Astra (`10`) | 1,040,915 (`104.1k`) | **26.61x** (`accel`) | **0.542** | 0.216 | **0.364** | **33.63%** | **99.38%** | Corpus maximum Krugman specialization & GDP velocity |
| `sol-castle-n20-01` | GPT-6.2 Sol (`20`) | 1,395,179 (`69.8k`) | **17.94x** (`accel`) | **0.134** | **0.004** | 0.081 | 2.86% | **99.66%** | Ultra-symmetric N=20 market compounder |
| `fable-contrib-n3-01` | Claude Fable 5.2 (`3`) | 41,873 (`14.0k`) | 5.00x (`decel`) | 0.119 | **0.369** | 0.311 | 7.90% | **0.00%** | Pure direct-delivery (`100% give`) specialist trap |
| `opus-contrib-n5-04` | Claude Opus 5.5 (`5`) | 25,552 (`5.1k`) | 5.93x (`linear`) | **0.700** | 0.348 | 0.233 | 1.20% | 45.52% | Corpus maximum wealth inequality (`wGini* = 0.700`) |

Compare **`astra-castle-n10-01`** (`Krugman = 0.364`, `wGini* = 0.542`, **`99.38%` market share**, `33.63%` trade/GDP -> `1.04M` score, **`26.61x` accelerating**) directly against **`fable-contrib-n3-01`** (`Krugman = 0.311`, `sHHI* = 0.369`, **`0.00%` market share** -> `41.9k` score, **`5.00x` decelerating**). Both achieve near-identical sectoral specialization; the institutional difference between automated public-listing clearing (`99.4% take`) and manual bilateral gifts (`100% give`) separates exponential autonomous growth from post-shutdown deceleration.

---

## 8. Synthesis & Design Implications for Multi-Agent Economics

1. **Division of labor is not a free lunch; it is a leveraged bet on exchange liquidity.** Specialization without automated, impersonal public-listing markets (`take` + policy loops) magnifies coordination bottlenecks and leaves cities brittle when agents sleep or shut down in Act II.
2. **Replication beats rigid specialization at large scale (`N >= 10`).** Under partial observability, cities that replicate balanced 10-good production across seats (`city_good_hhi ~ 0.12` to `0.14`, `sHHI* < 0.02`) while keeping `>99%` public-listing liquidity for brick/timber/wine shocks achieve the highest absolute wealth (`35.0M` in `GPT-6.3 Astra`, `13.8M` and `11.1M` in `GPT-6.2 Astra`) and peak Act II compounding (`189.33x`).
3. **Curriculum & Governance Implications (E-12 / SFT):** Training smaller open-weight swarms (e.g., Stage 5 SFT / Stage 6 MARL) should explicitly prioritize **(a) public listing `list`/`take` policy loops over bilateral `give`**, **(b) balanced 10-good macro chain completion (`city_good_hhi < 0.15`)**, and **(c) dedicated brick/timber clearing buffers** rather than ad-hoc manual specialization.

---

## Reproducibility

```bash
# Re-run full 151-city read-only SQLite macroeconomic audit
python experiments/s7_macro_economics/macro_economy_audit.py --workers 4 --permutations 1000

# Verify mathematical bounds ([0, 1] Gini & HHI), real-archive consistency, and hygiene
pytest -v experiments/s7_macro_economics/test_macro_economy.py
```
