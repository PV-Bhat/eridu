# Open Eridu Statistical Rigor Audit: Bootstrap CIs, Nonparametric Tests & MoE Power Analysis

> **Schema:** `eridu-s7-statistical-rigor-1.0` | **Generated:** `2026-12-19T22:21:13Z` | **Seed:** `20261219`
> **Primary Corpus:** `docs/eridu-v11-corpus.json` (`n = 98` complete 100-day runs, `76` Act II continuations, SHA-256 `e0fe0715e102d736...`)
> **Extended Archive (Read-Only):** `133` additional complete 100-day runs from `runs/*/run.sqlite` + `40` exact-BF16 Stage B 9B runs (`stage_b_policyonly_report.json`)
> **Resampling & Simulation:** `10,000` seeded bootstrap resamples (Percentile & BCa 95% CIs); `20,000` Monte Carlo trials/cell for MoE power curves.

---

## 1. Plain-English Executive Takeaways

1. **Heavy-tailed compounding requires nonparametric BCa intervals, not Gaussian mean +/- SD.** Across all `98` canonical runs in `eridu-v11-corpus.json`, median Day-100 wealth is `58.1k` (BCa 95% CI `[30.7k, 110.6k]`), while the arithmetic mean (`348.5k`) is pulled sharply upward by `GPT-6.2 Astra` compounding outliers. Median Act II multiple is `7.36x` (BCa 95% CI `[6.06x, 7.88x]`), median wake rate is `33.2%`, and median total refusal rate is `12.8%`.
2. **Frontier vs. small-model separation is strongest on Act II durability, execution cleanliness, and compact/9B baselines.** Comparing the 5 flagship frontier models (`n = 52`) against small/compact corpus models (`Hydrogen + Inkling`, `n = 38`), pooled Day-100 separation is modest (`delta = +0.288`, Holm `p = 0.1408`) because `Claude Opus 5.5` includes 10 solo runs while `Hydrogen` runs are multi-agent swarms; however, Day-400 wealth (`delta = +0.733`, Holm `p = 7.54e-06`) and total refusal rate (`delta = -0.772`, Holm `p = 1.64e-08`) separate decisively. Against `Inkling 2 Small + Mini` (`n = 14`), Day-100 separation reaches Cliff's delta `+0.898` (Holm `p = 8.80e-06`), and against compact open-weight 9B models (`Stage B`, `n = 40`), separation is nearly total at Cliff's delta `+0.998` (Holm `p = 1.19e-14`).
3. **Accelerating vs. decelerating Act II civilizations separate with maximum effect size (`delta = +1.000`) and drastically lower refusal rates.** Accelerating settlements (`n = 7`) achieve median Act II multiple `35.61x` (BCa 95% CI `[17.94x, 55.65x]`) versus `5.16x` for decelerating settlements (`n = 15`; Cliff's delta `+1.000`, Holm family `p = 0.0003`). Crucially, accelerating runs exhibit far cleaner execution: median total refusal rate `2.9%` vs. `12.4%` (Cliff's delta `-0.867`, Holm `p = 0.0079`) and policy refusal rate `0.9%` vs. `8.9%` (Cliff's delta `-1.000`, Holm `p = 0.0003`).
4. **Cooperative (`contrib`) framing produces strong model-specific gains, led by Anthropic.** Across matched `Claude Opus 5.5` runs (`contrib n = 30` vs. `standard n = 20`), cooperative framing raises Day-100 score from median `11.3k` to `23.9k` (Cliff's delta `+0.577`, Holm family `p = 0.0146`).
5. **Tonight's `n = 20` paired-seed Colab MoE batch hits the statistical sweet spot, while `n = 5` is nonparametrically unusable.** Empirical Stage B blocking (`r = 0.864` across identical seeds, cutting paired log-variance by `85.2%`, a `6.75x` sample-size multiplier!) gives `n = 20` paired seeds 80% power down to `d_z = 0.66` (`+9.4%` empirical lift; `+14.1%` at conservative `sigma_log = 0.20`) and 90% power down to `d_z = 0.76` (`+11.0%` empirical; `+16.5%` conservative). By contrast, `n = 5` paired seeds has **0.0% two-sided Wilcoxon/sign-flip power at alpha = 0.05** (minimum possible p-value is `2 / 2^5 = 0.0625 > 0.05`) and requires massive effects (`d_z = 1.68`) even under Gaussian paired t-tests.

---

## 2. Appendix Table A1: Bootstrap 95% CIs Across All 9 Canonical Models (`eridu-v11-corpus.json`)

Each cell reports **Median [BCa 95% CI]** from `10,000` seeded resamples. Both BCa and percentile intervals (for medians and arithmetic means) are archived in `bootstrap_ci_results.json`. Act II columns summarize runs with completed continuations (`n_act2`). Note that `2` stalled runs in `eridu-v11-corpus.json` early-stopped at Days 126 and 163 under the canonical `<0.1%/day` 10-day stall rule.

| Model | `n` (`n_act2`) | Day-100 Score [BCa 95% CI] | Day-400 Score [BCa 95% CI] | Act II Multiple [BCa 95% CI] | Wake Rate [BCa 95% CI] | Refusal Rate [BCa 95% CI] |
|---|---:|---|---|---|---|---|
| GPT-6.2 Astra | `7` (`7`) | 1.04M [349.5k, 2.56M] | 27.70M [12.97M, 224.06M] | 37.10x [26.80x, 55.65x] | 53.9% [42.3%, 66.6%] | 3.8% [2.9%, 4.4%] |
| GPT-6.2 Sol | `10` (`10`) | 432.1k [235.8k, 901.8k] | 4.91M [2.50M, 9.90M] | 12.15x [9.34x, 15.36x] | 28.5% [24.7%, 32.6%] | 0.9% [0.7%, 1.2%] |
| Gemini 4 Neon | `10` (`10`) | 240.5k [142.4k, 464.5k] | 2.75M [1.11M, 5.11M] | 9.63x [8.15x, 11.08x] | 24.6% [22.4%, 27.0%] | 4.1% [3.1%, 5.4%] |
| Claude Fable 5.2 | `7` (`1`) | 36.9k [30.7k, 67.5k] | 171.9k [171.9k, 171.9k] | 5.35x [5.35x, 5.35x] | 27.4% [23.8%, 41.0%] | 17.4% [14.1%, 18.6%] |
| GPT-6.1 Terra | `8` (`8`) | 42.7k [24.6k, 56.0k] | 204.9k [66.7k, 289.0k] | 4.48x [3.43x, 5.16x] | 56.0% [41.6%, 71.7%] | 22.3% [14.3%, 24.6%] |
| Gemini 4 Hydrogen | `24` (`24`) | 140.1k [71.0k, 198.6k] | 1.05M [463.8k, 1.50M] | 7.51x [6.90x, 7.78x] | 46.2% [38.0%, 52.7%] | 26.4% [20.2%, 31.6%] |
| Claude Opus 5.5 | `18` (`2`) | 13.0k [8,706, 17.5k] | 25.6k [20.3k, 30.9k] | 3.22x [3.19x, 3.25x] | 25.2% [21.0%, 29.0%] | 6.5% [2.5%, 10.6%] |
| Inkling 2 Small | `6` (`6`) | 4,831 [1,722, 9,933] | 13.8k [6,106, 34.3k] | 3.47x [1.89x, 3.99x] | 69.1% [55.6%, 76.4%] | 13.1% [10.6%, 16.0%] |
| Inkling 2 Mini | `8` (`8`) | 3,882 [1,828, 10.1k] | 12.5k [6,171, 30.7k] | 3.50x [2.96x, 3.92x] | 25.5% [21.2%, 32.2%] | 12.0% [6.9%, 25.0%] |

### Appendix Table A1b: Percentile vs. BCa 95% CI Comparison by Model (Day-100 Score & Act II Multiple)

| Model | Day-100 Median | Day-100 Percentile 95% CI | Day-100 BCa 95% CI | Act II Mult Median | Act II Percentile 95% CI | Act II BCa 95% CI |
|---|---:|---|---|---:|---|---|
| GPT-6.2 Astra | 1.04M | [349.5k, 2.56M] | [349.5k, 2.56M] | 37.10x | [26.80x, 55.65x] | [26.80x, 55.65x] |
| GPT-6.2 Sol | 432.1k | [235.8k, 993.3k] | [235.8k, 901.8k] | 12.15x | [8.98x, 15.36x] | [9.34x, 15.36x] |
| Gemini 4 Neon | 240.5k | [142.4k, 464.5k] | [142.4k, 464.5k] | 9.63x | [8.15x, 11.03x] | [8.15x, 11.08x] |
| Claude Fable 5.2 | 36.9k | [30.7k, 67.5k] | [30.7k, 67.5k] | 5.35x | [5.35x, 5.35x] | [5.35x, 5.35x] |
| GPT-6.1 Terra | 42.7k | [24.5k, 56.0k] | [24.6k, 56.0k] | 4.48x | [3.43x, 5.16x] | [3.43x, 5.16x] |
| Gemini 4 Hydrogen | 140.1k | [71.0k, 186.1k] | [71.0k, 198.6k] | 7.51x | [6.90x, 7.79x] | [6.90x, 7.78x] |
| Claude Opus 5.5 | 13.0k | [8,660, 17.5k] | [8,706, 17.5k] | 3.22x | [3.19x, 3.25x] | [3.19x, 3.25x] |
| Inkling 2 Small | 4,831 | [1,722, 9,933] | [1,722, 9,933] | 3.47x | [1.89x, 3.99x] | [1.89x, 3.99x] |
| Inkling 2 Mini | 3,882 | [1,631, 10.1k] | [1,828, 10.1k] | 3.50x | [2.92x, 3.92x] | [2.96x, 3.92x] |

## 3. Appendix Table A2: Bootstrap 95% CIs by Agent Count (`N = 1, 3, 5, 10, 20`)

Stratified across all `98` runs in `docs/eridu-v11-corpus.json`. Note that `N = 1` in `eridu-v11-corpus.json` comprises the 10 `Claude Opus 5.5` solo baseline replicates (`n_act2 = 0` in v11.0 corpus; extended multi-model solos appear in `standard_full_archive` below).

| Agent Count | `n` (`n_act2`) | Day-100 Score [BCa 95% CI] | Day-400 Score [BCa 95% CI] | Act II Multiple [BCa 95% CI] | Wake Rate [BCa 95% CI] | Refusal Rate [BCa 95% CI] |
|---|---:|---|---|---|---|---|
| `N=1` | `10` (`0`) | 13.3k [6,671, 20.0k] | N/A | N/A | 29.0% [24.0%, 32.0%] | 2.5% [1.5%, 5.0%] |
| `N=3` | `22` (`18`) | 27.0k [11.2k, 56.0k] | 222.0k [66.7k, 583.9k] | 6.66x [3.92x, 9.74x] | 46.8% [35.0%, 56.0%] | 11.1% [6.6%, 14.9%] |
| `N=5` | `26` (`25`) | 90.3k [29.7k, 186.0k] | 673.7k [171.9k, 2.12M] | 7.35x [5.17x, 9.90x] | 35.7% [28.8%, 52.6%] | 9.6% [4.3%, 13.8%] |
| `N=10` | `22` (`18`) | 140.1k [49.7k, 222.4k] | 1.24M [236.3k, 3.53M] | 7.66x [5.00x, 8.62x] | 36.4% [24.9%, 43.7%] | 17.2% [14.1%, 25.4%] |
| `N=20` | `18` (`15`) | 334.3k [75.4k, 487.2k] | 2.32M [1.53M, 7.63M] | 7.33x [5.16x, 9.28x] | 25.8% [20.9%, 34.2%] | 25.1% [15.3%, 29.6%] |

## 4. Appendix Table A3: Bootstrap 95% CIs by Treatment & Act II Regime

### 4.1 Treatments (Canonical Corpus + Read-Only SQLite & Stage B Extensions)

| Treatment | `n` (`n_act2`) | Day-100 Score [BCa 95% CI] | Day-400 Score [BCa 95% CI] | Act II Multiple [BCa 95% CI] | Wake Rate [BCa 95% CI] | Refusal Rate [BCa 95% CI] |
|---|---:|---|---|---|---|---|
| Standard (`eridu-v11-corpus.json`) | `98` (`76`) | 58.1k [31.1k, 114.0k] | 933.5k [270.9k, 1.64M] | 7.36x [5.94x, 7.95x] | 33.2% [29.0%, 38.4%] | 12.8% [7.3%, 15.4%] |
| Standard (Full Archive `runs/*`) | `149` (`119`) | 61.1k [40.2k, 102.5k] | 673.7k [354.2k, 1.16M] | 7.83x [7.35x, 9.34x] | 30.0% [27.4%, 34.2%] | 4.4% [3.0%, 7.1%] |
| Cooperative (`contrib`) | `79` (`79`) | 37.9k [27.9k, 69.1k] | 264.0k [204.4k, 375.7k] | 7.74x [6.93x, 8.24x] | 29.9% [26.0%, 36.4%] | 6.5% [3.8%, 9.8%] |
| Chat-Stripped Frontier (`policyonly`) | `1` (`1`) | 324.9k [324.9k, 324.9k] | 4.23M [4.23M, 4.23M] | 13.01x [13.01x, 13.01x] | 26.4% [26.4%, 26.4%] | 0.7% [0.7%, 0.7%] |
| Playbook Transfer (`gen1`/`gen2`) | `2` (`2`) | 188.4k [144.1k, 232.6k] | 3.65M [2.63M, 4.66M] | 21.82x [11.31x, 32.34x] | 14.1% [13.2%, 14.9%] | 4.5% [3.2%, 5.7%] |
| Stage B Exact-BF16 9B (`policyonly`) | `40` (`40`) | 750 [482, 1,593] | 3,052 [1,396, 4,765] | 3.29x [2.76x, 3.89x] | 88.0% [85.6%, 90.1%] | N/A (edit rej. only) |

### 4.2 Act II Dynamical Regimes (`eridu-v11-corpus.json`, `n = 76` Continuations)

| Act II Regime | `n` | Day-100 Score [BCa 95% CI] | Day-400 Score [BCa 95% CI] | Act II Multiple [BCa 95% CI] | Wake Rate [BCa 95% CI] | Total Refusal Rate [BCa 95% CI] | Policy Refusal Rate [BCa 95% CI] |
|---|---:|---|---|---|---|---|---|
| **Accelerating** | `7` | 1.04M [349.5k, 1.40M] | 25.03M [9.37M, 142.40M] | 35.61x [17.94x, 55.65x] | 42.3% [28.8%, 58.8%] | 2.9% [0.9%, 3.8%] | 0.9% [0.1%, 1.4%] |
| **Linear** | `52` | 110.0k [40.0k, 176.8k] | 792.4k [231.4k, 1.50M] | 7.48x [6.25x, 7.83x] | 38.5% [33.4%, 48.0%] | 14.8% [10.6%, 21.5%] | 15.1% [10.0%, 18.7%] |
| **Decelerating** | `15` | 71.0k [24.5k, 248.2k] | 289.0k [94.9k, 1.74M] | 5.16x [3.43x, 7.00x] | 31.2% [24.2%, 44.8%] | 12.4% [6.7%, 18.0%] | 8.9% [5.3%, 17.5%] |
| **Stalled** | `2` | 66.9k [24.6k, 109.1k] | 113.1k [27.0k, 199.2k] | 1.46x [1.09x, 1.83x] | 43.7% [24.0%, 63.4%] | 8.2% [2.2%, 14.3%] | 5.9% [2.0%, 9.9%] |

## 5. Appendix Table A4: Pairwise Mann-Whitney U, Cliff's Delta & Holm-Bonferroni Tests

Two-sided Mann-Whitney U tests paired with exact Cliff's delta (`delta in [-1, +1]`, Romano et al. 2006 magnitude: `<0.147` negligible, `<0.330` small, `<0.474` medium, `>=0.474` large) and step-down Holm-Bonferroni adjusted p-values within each hypothesis family (`p_Holm_fam`) and across the entire test battery (`p_Holm_all`).

### 5.1 Family 1: Frontier vs. Small Models

| Contrast (A vs. B) | Metric | `n_A / n_B` | Median A vs. B | Mann-Whitney `U` | Raw `p` | `p_Holm_fam` | Cliff's `delta` [95% CI] | Magnitude |
|---|---|---:|---|---:|---:|---:|---|---|
| Frontier Flagship (5 models) vs. Small/Compact Corpus (Hydrogen + Inkling) | `day100_score` | `52/38` | 109.9k vs. 40.0k | 1273.0 | 0.0201 | 0.1408 | +0.288 [+0.059, +0.511] | small |
| Frontier Flagship (5 models) vs. Small/Compact Corpus (Hydrogen + Inkling) | `day400_score` | `30/38` | 4.23M vs. 240.9k | 988.0 | 2.51e-07 | 7.54e-06 * | +0.733 [+0.532, +0.900] | large |
| Frontier Flagship (5 models) vs. Small/Compact Corpus (Hydrogen + Inkling) | `act2_multiple` | `30/38` | 11.12x vs. 6.37x | 974.0 | 6.24e-07 | 1.68e-05 * | +0.709 [+0.475, +0.895] | large |
| Frontier Flagship (5 models) vs. Small/Compact Corpus (Hydrogen + Inkling) | `wake_rate` | `52/38` | 27.4% vs. 44.0% | 412.0 | 2.58e-06 | 5.94e-05 * | -0.583 [-0.765, -0.383] | large |
| Frontier Flagship (5 models) vs. Small/Compact Corpus (Hydrogen + Inkling) | `refusal_rate` | `52/38` | 4.1% vs. 19.5% | 225.0 | 4.70e-10 | 1.64e-08 * | -0.772 [-0.892, -0.631] | large |
| Frontier Flagship (5 models) vs. Inkling 2 Small + Mini | `day100_score` | `52/14` | 109.9k vs. 4,831 | 691.0 | 3.04e-07 | 8.80e-06 * | +0.898 [+0.780, +0.978] | large |
| Frontier Flagship (5 models) vs. Inkling 2 Small + Mini | `day400_score` | `30/14` | 4.23M vs. 13.4k | 411.0 | 4.37e-07 | 1.22e-05 * | +0.957 [+0.871, +1.000] | large |
| Frontier Flagship (5 models) vs. Inkling 2 Small + Mini | `act2_multiple` | `30/14` | 11.12x vs. 3.50x | 389.0 | 6.87e-06 | 0.0001 * | +0.852 [+0.667, +1.000] | large |
| Frontier Flagship (5 models) vs. Inkling 2 Small + Mini | `wake_rate` | `52/14` | 27.4% vs. 35.6% | 242.0 | 0.0567 | 0.3333 | -0.335 [-0.690, +0.041] | medium |
| Frontier Flagship (5 models) vs. Inkling 2 Small + Mini | `refusal_rate` | `52/14` | 4.1% vs. 13.1% | 145.0 | 0.0006 | 0.0061 * | -0.602 [-0.791, -0.382] | large |
| Top-3 Compounding Frontier (Astra/Sol/Neon) vs. Small/Compact Corpus (Hydrogen + Inkling) | `day100_score` | `27/38` | 351.3k vs. 40.0k | 918.0 | 7.26e-08 | 2.25e-06 * | +0.789 [+0.624, +0.914] | large |
| Top-3 Compounding Frontier (Astra/Sol/Neon) vs. Small/Compact Corpus (Hydrogen + Inkling) | `day400_score` | `27/38` | 5.18M vs. 240.9k | 954.0 | 4.52e-09 | 1.49e-07 * | +0.860 [+0.721, +0.961] | large |
| Top-3 Compounding Frontier (Astra/Sol/Neon) vs. Small/Compact Corpus (Hydrogen + Inkling) | `act2_multiple` | `27/38` | 12.26x vs. 6.37x | 947.0 | 7.89e-09 | 2.53e-07 * | +0.846 [+0.667, +0.971] | large |
| Top-3 Compounding Frontier (Astra/Sol/Neon) vs. Small/Compact Corpus (Hydrogen + Inkling) | `wake_rate` | `27/38` | 27.7% vs. 44.0% | 274.0 | 0.0015 | 0.0120 * | -0.466 [-0.713, -0.201] | medium |
| Top-3 Compounding Frontier (Astra/Sol/Neon) vs. Small/Compact Corpus (Hydrogen + Inkling) | `refusal_rate` | `27/38` | 2.9% vs. 19.5% | 6.0 | 1.56e-11 | 5.60e-10 * | -0.988 [-1.000, -0.953] | large |
| GPT-6.2 Astra vs. Inkling 2 Mini | `day100_score` | `7/8` | 1.04M vs. 3,882 | 56.0 | 0.0003 | 0.0044 * | +1.000 [+1.000, +1.000] | large |
| GPT-6.2 Astra vs. Inkling 2 Mini | `day400_score` | `7/8` | 27.70M vs. 12.5k | 56.0 | 0.0003 | 0.0044 * | +1.000 [+1.000, +1.000] | large |
| GPT-6.2 Astra vs. Inkling 2 Mini | `act2_multiple` | `7/8` | 37.10x vs. 3.50x | 56.0 | 0.0003 | 0.0044 * | +1.000 [+1.000, +1.000] | large |
| GPT-6.2 Astra vs. Inkling 2 Mini | `wake_rate` | `7/8` | 53.9% vs. 25.5% | 55.0 | 0.0006 | 0.0061 * | +0.964 [+0.786, +1.000] | large |
| GPT-6.2 Astra vs. Inkling 2 Mini | `refusal_rate` | `7/8` | 3.8% vs. 12.0% | 0.0 | 0.0003 | 0.0044 * | -1.000 [-1.000, -1.000] | large |
| GPT-6.2 Sol vs. Inkling 2 Mini | `day100_score` | `10/8` | 432.1k vs. 3,882 | 80.0 | 4.57e-05 | 0.0009 * | +1.000 [+1.000, +1.000] | large |
| GPT-6.2 Sol vs. Inkling 2 Mini | `day400_score` | `10/8` | 4.91M vs. 12.5k | 80.0 | 4.57e-05 | 0.0009 * | +1.000 [+1.000, +1.000] | large |
| GPT-6.2 Sol vs. Inkling 2 Mini | `act2_multiple` | `10/8` | 12.15x vs. 3.50x | 80.0 | 4.57e-05 | 0.0009 * | +1.000 [+1.000, +1.000] | large |
| GPT-6.2 Sol vs. Inkling 2 Mini | `wake_rate` | `10/8` | 28.5% vs. 25.5% | 46.0 | 0.6334 | 0.6334 | +0.150 [-0.425, +0.700] | small |
| GPT-6.2 Sol vs. Inkling 2 Mini | `refusal_rate` | `10/8` | 0.9% vs. 12.0% | 0.0 | 4.57e-05 | 0.0009 * | -1.000 [-1.000, -1.000] | large |
| GPT-6.2 Astra vs. Gemini 4 Hydrogen | `day100_score` | `7/24` | 1.04M vs. 140.1k | 157.0 | 0.0001 | 0.0022 * | +0.869 [+0.643, +1.000] | large |
| GPT-6.2 Astra vs. Gemini 4 Hydrogen | `day400_score` | `7/24` | 27.70M vs. 1.05M | 168.0 | 7.61e-07 | 1.98e-05 * | +1.000 [+1.000, +1.000] | large |
| GPT-6.2 Astra vs. Gemini 4 Hydrogen | `act2_multiple` | `7/24` | 37.10x vs. 7.51x | 168.0 | 7.61e-07 | 1.98e-05 * | +1.000 [+1.000, +1.000] | large |
| GPT-6.2 Astra vs. Gemini 4 Hydrogen | `wake_rate` | `7/24` | 53.9% vs. 46.2% | 113.0 | 0.1824 | 0.5471 | +0.345 [-0.143, +0.798] | medium |
| GPT-6.2 Astra vs. Gemini 4 Hydrogen | `refusal_rate` | `7/24` | 3.8% vs. 26.4% | 0.0 | 7.61e-07 | 1.98e-05 * | -1.000 [-1.000, -1.000] | large |
| GPT-6.2 Astra vs. Claude Opus 5.5 | `day100_score` | `7/18` | 1.04M vs. 13.0k | 126.0 | 4.16e-06 | 9.15e-05 * | +1.000 [+1.000, +1.000] | large |
| GPT-6.2 Astra vs. Claude Opus 5.5 | `day400_score` | `7/2` | 27.70M vs. 25.6k | 14.0 | 0.0556 | 0.3333 | +1.000 [+1.000, +1.000] | large |
| GPT-6.2 Astra vs. Claude Opus 5.5 | `act2_multiple` | `7/2` | 37.10x vs. 3.22x | 14.0 | 0.0556 | 0.3333 | +1.000 [+1.000, +1.000] | large |
| GPT-6.2 Astra vs. Claude Opus 5.5 | `wake_rate` | `7/18` | 53.9% vs. 25.2% | 124.0 | 0.0002 | 0.0037 * | +0.968 [+0.857, +1.000] | large |
| GPT-6.2 Astra vs. Claude Opus 5.5 | `refusal_rate` | `7/18` | 3.8% vs. 6.5% | 45.0 | 0.2971 | 0.5943 | -0.286 [-0.698, +0.159] | small |
| Frontier Flagship (5 models) vs. Open-Weight 9B Stage B (Qwen3.5 + SmolSwarm) | `day100_score` | `52/40` | 109.9k vs. 750 | 2078.0 | 3.04e-16 | 1.19e-14 * | +0.998 [+0.991, +1.000] | large |
| Frontier Flagship (5 models) vs. Open-Weight 9B Stage B (Qwen3.5 + SmolSwarm) | `day400_score` | `30/40` | 4.23M vs. 3,052 | 1200.0 | 1.12e-12 | 4.14e-11 * | +1.000 [+1.000, +1.000] | large |
| Frontier Flagship (5 models) vs. Open-Weight 9B Stage B (Qwen3.5 + SmolSwarm) | `act2_multiple` | `30/39` | 11.12x vs. 3.29x | 1086.0 | 1.37e-09 | 4.67e-08 * | +0.856 [+0.687, +0.983] | large |
| Frontier Flagship (5 models) vs. Open-Weight 9B Stage B (Qwen3.5 + SmolSwarm) | `wake_rate` | `52/40` | 27.4% vs. 88.0% | 5.0 | 3.67e-16 | 1.40e-14 * | -0.995 [-1.000, -0.983] | large |

### 5.2 Family 2: Act II Regimes (Accelerating vs. Decelerating / Linear)

| Contrast (A vs. B) | Metric | `n_A / n_B` | Median A vs. B | Mann-Whitney `U` | Raw `p` | `p_Holm_fam` | Cliff's `delta` [95% CI] | Magnitude |
|---|---|---:|---|---:|---:|---:|---|---|
| Accelerating (v11 corpus) vs. Decelerating (v11 corpus) | `day100_score` | `7/15` | 1.04M vs. 71.0k | 96.0 | 0.0011 | 0.0132 * | +0.829 [+0.543, +1.000] | large |
| Accelerating (v11 corpus) vs. Decelerating (v11 corpus) | `day400_score` | `7/15` | 25.03M vs. 289.0k | 104.0 | 2.35e-05 | 0.0005 * | +0.981 [+0.886, +1.000] | large |
| Accelerating (v11 corpus) vs. Decelerating (v11 corpus) | `act2_multiple` | `7/15` | 35.61x vs. 5.16x | 105.0 | 1.17e-05 | 0.0003 * | +1.000 [+1.000, +1.000] | large |
| Accelerating (v11 corpus) vs. Decelerating (v11 corpus) | `wake_rate` | `7/15` | 42.3% vs. 31.2% | 67.0 | 0.3322 | 1.0000 | +0.276 [-0.238, +0.771] | small |
| Accelerating (v11 corpus) vs. Decelerating (v11 corpus) | `refusal_rate` | `7/15` | 2.9% vs. 12.4% | 7.0 | 0.0005 | 0.0079 * | -0.867 [-1.000, -0.619] | large |
| Accelerating (v11 corpus) vs. Decelerating (v11 corpus) | `policy_refusal_rate` | `7/15` | 0.9% vs. 8.9% | 0.0 | 1.17e-05 | 0.0003 * | -1.000 [-1.000, -1.000] | large |
| Accelerating (v11 corpus) vs. Linear (v11 corpus) | `day100_score` | `7/52` | 1.04M vs. 110.0k | 325.0 | 0.0003 | 0.0048 * | +0.786 [+0.555, +0.956] | large |
| Accelerating (v11 corpus) vs. Linear (v11 corpus) | `day400_score` | `7/52` | 25.03M vs. 792.4k | 349.0 | 3.31e-06 | 8.27e-05 * | +0.918 [+0.808, +1.000] | large |
| Accelerating (v11 corpus) vs. Linear (v11 corpus) | `act2_multiple` | `7/52` | 35.61x vs. 7.48x | 356.0 | 3.87e-07 | 1.08e-05 * | +0.956 [+0.874, +1.000] | large |
| Accelerating (v11 corpus) vs. Linear (v11 corpus) | `wake_rate` | `7/52` | 42.3% vs. 38.5% | 200.0 | 0.6817 | 1.0000 | +0.099 [-0.368, +0.539] | negligible |
| Accelerating (v11 corpus) vs. Linear (v11 corpus) | `refusal_rate` | `7/52` | 2.9% vs. 14.8% | 49.0 | 0.0009 | 0.0117 * | -0.731 [-0.890, -0.538] | large |
| Accelerating (v11 corpus) vs. Linear (v11 corpus) | `policy_refusal_rate` | `7/52` | 0.9% vs. 15.1% | 55.0 | 0.0030 | 0.0333 * | -0.698 [-0.868, -0.500] | large |
| Linear (v11 corpus) vs. Decelerating (v11 corpus) | `day100_score` | `52/15` | 110.0k vs. 71.0k | 401.0 | 0.8745 | 1.0000 | +0.028 [-0.292, +0.338] | negligible |
| Linear (v11 corpus) vs. Decelerating (v11 corpus) | `day400_score` | `52/15` | 792.4k vs. 289.0k | 425.0 | 0.6038 | 1.0000 | +0.090 [-0.218, +0.418] | negligible |
| Linear (v11 corpus) vs. Decelerating (v11 corpus) | `act2_multiple` | `52/15` | 7.48x vs. 5.16x | 498.0 | 0.1059 | 1.0000 | +0.277 [-0.064, +0.577] | small |
| Linear (v11 corpus) vs. Decelerating (v11 corpus) | `wake_rate` | `52/15` | 38.5% vs. 31.2% | 478.0 | 0.1881 | 1.0000 | +0.226 [-0.108, +0.554] | small |
| Linear (v11 corpus) vs. Decelerating (v11 corpus) | `refusal_rate` | `52/15` | 14.8% vs. 12.4% | 421.0 | 0.6464 | 1.0000 | +0.079 [-0.228, +0.377] | negligible |
| Linear (v11 corpus) vs. Decelerating (v11 corpus) | `policy_refusal_rate` | `52/15` | 15.1% vs. 8.9% | 425.0 | 0.6038 | 1.0000 | +0.090 [-0.215, +0.374] | negligible |
| Accelerating (v11 corpus) vs. Non-Accelerating (v11 corpus) | `day100_score` | `7/69` | 1.04M vs. 93.7k | 435.0 | 0.0001 | 0.0025 * | +0.801 [+0.594, +0.959] | large |
| Accelerating (v11 corpus) vs. Non-Accelerating (v11 corpus) | `day400_score` | `7/69` | 25.03M vs. 466.4k | 467.0 | 6.66e-07 | 1.80e-05 * | +0.934 [+0.847, +0.996] | large |
| Accelerating (v11 corpus) vs. Non-Accelerating (v11 corpus) | `act2_multiple` | `7/69` | 35.61x vs. 6.98x | 475.0 | 6.04e-08 | 1.81e-06 * | +0.967 [+0.901, +1.000] | large |
| Accelerating (v11 corpus) vs. Non-Accelerating (v11 corpus) | `wake_rate` | `7/69` | 42.3% vs. 38.0% | 274.0 | 0.5654 | 1.0000 | +0.135 [-0.346, +0.594] | negligible |
| Accelerating (v11 corpus) vs. Non-Accelerating (v11 corpus) | `refusal_rate` | `7/69` | 2.9% vs. 14.3% | 60.0 | 0.0004 | 0.0070 * | -0.752 [-0.892, -0.586] | large |
| Accelerating (v11 corpus) vs. Non-Accelerating (v11 corpus) | `policy_refusal_rate` | `7/69` | 0.9% vs. 14.9% | 55.0 | 0.0008 | 0.0117 * | -0.772 [-0.905, -0.611] | large |
| Accelerating (extended archive) vs. Decelerating (extended archive) | `day100_score` | `13/29` | 349.5k vs. 71.0k | 322.0 | 0.0003 | 0.0050 * | +0.708 [+0.448, +0.894] | large |
| Accelerating (extended archive) vs. Decelerating (extended archive) | `day400_score` | `13/29` | 12.97M vs. 337.7k | 369.0 | 9.72e-07 | 2.53e-05 * | +0.958 [+0.873, +1.000] | large |
| Accelerating (extended archive) vs. Decelerating (extended archive) | `act2_multiple` | `13/29` | 48.34x vs. 5.52x | 377.0 | 3.14e-07 | 9.10e-06 * | +1.000 [+1.000, +1.000] | large |
| Accelerating (extended archive) vs. Decelerating (extended archive) | `wake_rate` | `13/29` | 35.7% vs. 31.6% | 181.0 | 0.8489 | 1.0000 | -0.040 [-0.480, +0.401] | negligible |
| Accelerating (extended archive) vs. Decelerating (extended archive) | `refusal_rate` | `13/29` | 1.6% vs. 7.6% | 51.0 | 0.0002 | 0.0037 * | -0.729 [-0.905, -0.475] | large |
| Accelerating (extended archive) vs. Decelerating (extended archive) | `policy_refusal_rate` | `13/29` | 0.9% vs. 6.1% | 25.0 | 9.21e-06 | 0.0002 * | -0.867 [-0.989, -0.708] | large |

### 5.3 Family 3: Treatments (`contrib` vs. `standard`) and Scale Contrasts

| Contrast (A vs. B) | Metric | `n_A / n_B` | Median A vs. B | Mann-Whitney `U` | Raw `p` | `p_Holm_fam` | Cliff's `delta` [95% CI] | Magnitude |
|---|---|---:|---|---:|---:|---:|---|---|
| Large Swarm N=20 (v11 corpus) vs. Solo N=1 (v11 corpus) | `day100_score` | `18/10` | 334.3k vs. 13.3k | 163.0 | 0.0005 | 0.0122 * | +0.811 [+0.556, +0.978] | large |
| Large Swarm N=20 (v11 corpus) vs. Solo N=1 (v11 corpus) | `wake_rate` | `18/10` | 25.8% vs. 29.0% | 84.0 | 0.7919 | 1.0000 | -0.067 [-0.489, +0.378] | negligible |
| Large Swarm N=20 (v11 corpus) vs. Solo N=1 (v11 corpus) | `refusal_rate` | `18/10` | 25.1% vs. 2.5% | 158.0 | 0.0012 | 0.0266 * | +0.756 [+0.433, +0.978] | large |
| Large Swarm N=20 (v11 corpus) vs. Small Swarm N=3 (v11 corpus) | `day100_score` | `18/22` | 334.3k vs. 27.0k | 312.0 | 0.0020 | 0.0427 * | +0.576 [+0.263, +0.854] | large |
| Large Swarm N=20 (v11 corpus) vs. Small Swarm N=3 (v11 corpus) | `day400_score` | `15/18` | 2.32M vs. 222.0k | 209.0 | 0.0079 | 0.1339 | +0.548 [+0.170, +0.859] | large |
| Large Swarm N=20 (v11 corpus) vs. Small Swarm N=3 (v11 corpus) | `act2_multiple` | `15/18` | 7.33x vs. 6.66x | 148.0 | 0.6513 | 1.0000 | +0.096 [-0.304, +0.496] | negligible |
| Large Swarm N=20 (v11 corpus) vs. Small Swarm N=3 (v11 corpus) | `wake_rate` | `18/22` | 25.8% vs. 46.8% | 65.0 | 0.0003 | 0.0079 * | -0.672 [-0.874, -0.399] | large |
| Large Swarm N=20 (v11 corpus) vs. Small Swarm N=3 (v11 corpus) | `refusal_rate` | `18/22` | 25.1% vs. 11.1% | 301.0 | 0.0053 | 0.1012 | +0.520 [+0.161, +0.828] | large |
| Contrib Framing (matched models) vs. Standard Framing (matched models) | `day100_score` | `79/105` | 37.9k vs. 91.5k | 3475.0 | 0.0602 | 0.9033 | -0.162 [-0.314, +0.005] | small |
| Contrib Framing (matched models) vs. Standard Framing (matched models) | `day400_score` | `79/75` | 264.0k vs. 917.5k | 2203.0 | 0.0061 | 0.1094 | -0.256 [-0.436, -0.082] | small |
| Contrib Framing (matched models) vs. Standard Framing (matched models) | `act2_multiple` | `79/75` | 7.74x vs. 8.19x | 2522.0 | 0.1117 | 1.0000 | -0.149 [-0.333, +0.036] | small |
| Contrib Framing (matched models) vs. Standard Framing (matched models) | `wake_rate` | `79/105` | 29.9% vs. 30.0% | 3897.0 | 0.4844 | 1.0000 | -0.060 [-0.231, +0.114] | negligible |
| Contrib Framing (matched models) vs. Standard Framing (matched models) | `refusal_rate` | `79/105` | 6.5% vs. 4.4% | 4216.0 | 0.8491 | 1.0000 | +0.017 [-0.145, +0.185] | negligible |
| Claude Opus 5.5 Contrib vs. Claude Opus 5.5 Standard | `day100_score` | `30/20` | 23.9k vs. 11.3k | 473.0 | 0.0006 | 0.0146 * | +0.577 [+0.313, +0.803] | large |
| Claude Opus 5.5 Contrib vs. Claude Opus 5.5 Standard | `wake_rate` | `30/20` | 30.0% vs. 26.4% | 418.0 | 0.0199 | 0.3191 | +0.393 [+0.098, +0.658] | medium |
| Claude Opus 5.5 Contrib vs. Claude Opus 5.5 Standard | `refusal_rate` | `30/20` | 10.0% vs. 5.8% | 389.0 | 0.0797 | 1.0000 | +0.297 [-0.047, +0.590] | small |
| Claude Fable 5.2 Contrib vs. Claude Fable 5.2 Standard | `day100_score` | `7/7` | 61.9k vs. 36.9k | 37.0 | 0.1282 | 1.0000 | +0.510 [-0.143, +0.918] | large |
| Claude Fable 5.2 Contrib vs. Claude Fable 5.2 Standard | `wake_rate` | `7/7` | 60.5% vs. 27.4% | 49.0 | 0.0021 | 0.0428 * | +1.000 [+1.000, +1.000] | large |
| Claude Fable 5.2 Contrib vs. Claude Fable 5.2 Standard | `refusal_rate` | `7/7` | 20.2% vs. 17.4% | 25.0 | 1.0000 | 1.0000 | +0.020 [-0.592, +0.714] | negligible |
| Gemini 4 Hydrogen Contrib vs. Gemini 4 Hydrogen Standard | `day100_score` | `20/36` | 29.9k vs. 50.6k | 284.0 | 0.1967 | 1.0000 | -0.211 [-0.522, +0.122] | small |
| Gemini 4 Hydrogen Contrib vs. Gemini 4 Hydrogen Standard | `wake_rate` | `20/36` | 31.4% vs. 39.5% | 276.5 | 0.1557 | 1.0000 | -0.232 [-0.542, +0.099] | small |
| Gemini 4 Hydrogen Contrib vs. Gemini 4 Hydrogen Standard | `refusal_rate` | `20/36` | 8.3% vs. 19.3% | 260.0 | 0.0888 | 1.0000 | -0.278 [-0.567, +0.036] | small |
| Gemini 4 Neon Contrib vs. Gemini 4 Neon Standard | `day100_score` | `20/22` | 139.8k vs. 130.4k | 263.0 | 0.2845 | 1.0000 | +0.195 [-0.168, +0.532] | small |
| Gemini 4 Neon Contrib vs. Gemini 4 Neon Standard | `wake_rate` | `20/22` | 21.3% vs. 22.8% | 185.5 | 0.3914 | 1.0000 | -0.157 [-0.495, +0.209] | small |
| Gemini 4 Neon Contrib vs. Gemini 4 Neon Standard | `refusal_rate` | `20/22` | 0.7% vs. 2.1% | 199.5 | 0.6078 | 1.0000 | -0.093 [-0.455, +0.261] | negligible |

## 6. Appendix Table A5: Monte Carlo Statistical Power Analysis for Tonight's Colab MoE Batch

**Empirical Grounding (`runs/stage_b_policyonly/stage_b_policyonly_report.json`, `n = 10` paired seeds `311..320`, `N = 4`):** World-seed blocking yields Pearson `r = 0.8635` on Day-100 total score (`r_log = 0.8693`), cutting paired-difference log-variance by **`85.2%`** (equivalent to a **`6.75x`** sample-size multiplier over unpaired seeds!). Empirical paired log-SDs are `sigma_log(D100) = 0.1363` and `sigma_log(E_tot/1k_out) = 0.1591`. To protect tonight's `Qwen4-35B-A3B-FP8` vs. `NemoChonk-Nano-95B-A7B-Preview` batch against wider MoE compounding spread, MDEs are reported at empirical (`0.1363`), conservative (`0.20`), and stress-test (`0.25`) tiers over `20,000` Monte Carlo trials/cell.

### 6.1 Minimum Detectable Effect Sizes (MDE) at 80% and 90% Power (`alpha = 0.05`, Two-Sided)

| Paired Seeds (`n`) | `df` | 80% MDE `d_z` (Paired `t`) | 80% MDE `d_z` (Holm-3) | 80% MDE `d_z` (Wilcoxon) | 80% Lift (`sigma=0.136`) | 80% Lift (`sigma=0.20`) | 80% Lift (`sigma=0.25`) | 90% MDE `d_z` (Paired `t`) | 90% MDE `d_z` (Wilcoxon) | 90% Lift (`sigma=0.136`) | 90% Lift (`sigma=0.20`) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `5` | `4` | 1.68 | 2.29 | Infeasible (min p=0.0625) | +25.8% | +40.0% | +52.3% | 1.97 | Infeasible | +30.7% | +48.2% |
| `10` | `9` | 1.00 | 1.22 | 1.03 | +14.5% | +22.0% | +28.3% | 1.15 | 1.18 | +17.0% | +26.0% |
| `15` | `14` | 0.78 | 0.93 | 0.81 | +11.2% | +16.8% | +21.5% | 0.90 | 0.93 | +13.1% | +19.7% |
| **`20`** | `19` | **0.66** | 0.78 | 0.68 | +9.4% | +14.1% | +18.0% | **0.76** | 0.78 | +11.0% | +16.5% |
| `30` | `29` | 0.53 | 0.62 | 0.54 | +7.5% | +11.2% | +14.1% | 0.61 | 0.63 | +8.7% | +13.0% |

### 6.2 Monte Carlo Power Curves Across Effect Sizes (`d_z`, Paired `t` / Exact Wilcoxon at `alpha = 0.05`)

| Paired Seeds (`n`) | Test | `d_z=0.00` | `d_z=0.30` | `d_z=0.50` | `d_z=0.65` | `d_z=0.80` | `d_z=1.00` | `d_z=1.20` | `d_z=1.50` |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `5` | Paired `t` (`alpha=0.05`) | 5.0% | 8.5% | 14.2% | 20.5% | 28.4% | 40.5% | 52.7% | 70.8% |
| `5` | Paired `t` (Holm-3 `0.0167`) | 1.5% | 3.1% | 5.5% | 8.5% | 12.1% | 19.3% | 27.3% | 42.1% |
| `5` | Exact Wilcoxon (`alpha=0.05`) | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| `10` | Paired `t` (`alpha=0.05`) | 5.0% | 13.7% | 29.0% | 45.6% | 62.0% | 80.4% | 92.1% | 98.6% |
| `10` | Paired `t` (Holm-3 `0.0167`) | 1.5% | 5.7% | 14.3% | 25.8% | 40.1% | 61.1% | 78.2% | 93.6% |
| `10` | Exact Wilcoxon (`alpha=0.05`) | 4.7% | 13.2% | 28.1% | 43.8% | 60.0% | 78.8% | 90.8% | 98.2% |
| `15` | Paired `t` (`alpha=0.05`) | 5.2% | 19.4% | 44.2% | 64.8% | 82.6% | 94.7% | 99.1% | 100.0% |
| `15` | Paired `t` (Holm-3 `0.0167`) | 1.7% | 9.2% | 26.2% | 44.9% | 64.9% | 85.7% | 95.9% | 99.8% |
| `15` | Exact Wilcoxon (`alpha=0.05`) | 4.9% | 18.2% | 42.7% | 62.4% | 80.2% | 93.7% | 98.7% | 100.0% |
| `20` | Paired `t` (`alpha=0.05`) | 5.0% | 24.5% | 56.4% | 78.7% | 92.5% | 98.9% | 99.9% | 100.0% |
| `20` | Paired `t` (Holm-3 `0.0167`) | 1.8% | 12.4% | 37.2% | 60.9% | 82.1% | 96.0% | 99.4% | 100.0% |
| `20` | Exact Wilcoxon (`alpha=0.05`) | 4.8% | 23.3% | 54.1% | 76.4% | 91.5% | 98.5% | 99.9% | 100.0% |
| `30` | Paired `t` (`alpha=0.05`) | 4.9% | 35.8% | 75.4% | 93.2% | 98.7% | 99.9% | 100.0% | 100.0% |
| `30` | Paired `t` (Holm-3 `0.0167`) | 1.7% | 20.4% | 58.3% | 83.9% | 96.0% | 99.7% | 100.0% | 100.0% |
| `30` | Exact Wilcoxon (`alpha=0.05`) | 5.0% | 34.2% | 73.6% | 92.0% | 98.4% | 99.9% | 100.0% | 100.0% |

### 6.3 Operational Recommendation for Tonight's Colab MoE Run

- **Do NOT stop at `n = 5`:** Exact two-sided nonparametric inference (`Wilcoxon` or `sign-flip permutation`) cannot reach `p < 0.05` at `n = 5` (`min p = 0.0625`), and paired `t` requires `d_z >= 1.68` (`+25.8%` empirical / `+40.0%` conservative) for 80% power.
- **`n = 10` (`311..320` anchor block) is viable only for large effects:** Reaches 80% paired-`t` power at `d_z = 1.00` (`+14.5%` empirical / `+22.0%` conservative), matching our completed Stage B anchor seeds directly.
- **`n = 20` (`311..330` pre-registered tonight grid) is the recommended default:** Delivers **80% paired-`t` power down to `d_z = 0.66` (`+9.4%` empirical / `+14.1%` conservative)**, **80% Holm-3 FWER-controlled power down to `d_z = 0.78`**, **80% distribution-free Wilcoxon power down to `d_z = 0.68`**, and **90% paired-`t` power down to `d_z = 0.76`**, equivalent to `~135` unpaired seeds per arm thanks to `r = 0.864` seed blocking.
- **`n = 30` yields diminishing returns for tonight's GPU budget:** Tightens 80% MDE modestly from `d_z = 0.66` to `d_z = 0.53` (`+9.4%` to `+7.5%` empirical) at `+50%` GPU-hour cost, making `n = 20` the optimal frontier between statistical rigor and Colab Ultra quota efficiency.

---

## 7. Methodological Notes & Verification

1. **Reproducibility:** Every stratum uses an independent SHA-256-derived 32-bit RNG seed (`base_seed = 20261219`), making all 10,000-resample CIs and 20,000-trial power curves bit-reproducible across platforms and invariant to stratum ordering.
2. **BCa Tie & Small-Sample Handling:** Bias-correction `z0` uses mid-p tie adjustment `(count(boot < obs) + 0.5 * count(boot == obs)) / B` to prevent discrete-median bias; acceleration `a` uses exact leave-one-out jackknife with explicit zero-variance and domain guards.
3. **Read-Only Engine Integrity:** Zero modifications were made to `eridu/` or `docs/eridu-v11-corpus.json`. Every SQLite database was opened strictly via `mode=ro` URI, and cache hits in `docs/v11.2/run_telemetry_cache.json` were verified byte-for-byte on live `run.sqlite` file size.
4. **Exploratory vs. Confirmatory Framing:** All archived frontier corpus comparisons (Sections 2 to 5) are exploratory/descriptive with explicit Holm-Bonferroni adjustment; tonight's `n = 20` MoE grid (`311..330`) is pre-registered confirmatory.
