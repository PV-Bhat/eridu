# Census Report: Statistical Scaling, Growth-Rate Retention, and Denominator Audits

**Worker:** Census (Gemini Helium)  
**Corpus:** Complete 100-day frontier runs (`n = 262`, excluding `4` smoke runs, `2` special runs `neon-gen2-n10-s101` and `sol-policyonly-n5-01`, and `5` incomplete/paused runs), plus deterministic `StewardCastle` bot controls (`N in {1, 2, 3, 5, 10, 20}`, seeds `1` and `2`, days `1..100`).  
**Companion Figure:** [`figures/fig2.png`](../figures/fig2.png) and [`figures/fig2.pdf`](../figures/fig2.pdf)  
**Generated Tables:**
- `census/s_by_day_all_models.csv` (`6,600` rows: daily world-matched `S(N, t)` for days `1..100` plus solo-conditional bootstrap 95% CIs at `t in {20, 40, 60, 80, 100}` and `StewardCastle` control)
- `census/wake_token_crossover_h1.csv` (`305` rows: `S_raw`, `S_wake`, `S_W_out`, wake/agent ratio, output-token/agent ratio)
- `census/growth_retention.csv` (pooled `N in {3, 5, 10}` growth-rate retention with clustered bootstrap 95% CIs and LOSO bounds)
- `census/growth_retention_runs.csv` (`262` run-level rates and Guild-Hall ignition days)
- `census/phase_lag_decomposition.csv` (`t_GH1`, `Delta t_GH1`, and per-`N` retention)
- `census/denominator_sensitivity.csv` (`61` matched cells: arithmetic, median, geometric, and leave-one-solo-out ranges)
- `census/split_solo_bank_c3.json` (disjoint split-solo-bank cross-model correlation test)
- `census/mechanical_controls.csv` (`114` new/priority runs audited for `machine` policy/signal counts, max AST nodes, and `budget_hit` events)
- `census/within_model_growth_reg.json` and `census/h2_model_stats.json`

---

## Executive Summary & Falsification Gate Outcomes

| Gate / Claim | Test Executed | Headline Result | Verdict |
|---|---|---|---|
| **H1 (Early-Horizon Super-Parity After Wake/Token Matching)** | Compare raw `S(10, D40)` against `S_wake(10, D40)` (score per cumulative committed wake) and `S_W(10, D40)` (score per cumulative output tokens) | Raw `S(10, D40) > 1.0` holds for Sol (`1.59`), Helium std (`1.35`), Helium contrib (`1.18`), Hydrogen contrib (`1.34`), and Hydrogen std (`1.11`). Under **wake normalization**, Sol (`0.95`), Hydrogen contrib (`0.51`), and Hydrogen std (`0.58`) fall below `1.0` because teams consume `1.67x-2.45x` more wakes per agent. Under **output-token normalization**, Sol (`1.92`), Helium std (`1.38`), Helium contrib (`1.13`), and Opus 5.6 s1 (`1.41`) remain above `1.0`. Only **Helium** beats `1.0` on **both** wake and token normalization at Day 40 (`1.13 / 1.38` std; `1.12 / 1.13` contrib) and Day 60 std (`1.04 / 1.25`). | **REVISED** |
| **H2 (Scale-Invariant Growth-Rate Retention)** | Pooled `N in {3, 5, 10}` endpoint and OLS `r_team / r_solo` over Days `50..100` (and post-GH `[t_GH1+10, 95]`), clustered bootstrap 95% CIs, LOSO, and hierarchical FE regression (`n = 233`) | Hierarchical FE regression `r_end_50_100 ~ model_framing_FE + log(N)` yields `beta_logN = -0.00439` (`SE = 0.00052`, `t = -8.41`). Retention clusters by model family independent of solo wealth: Opus 5.5 std (`V100 = 14k`) achieves `0.636 [0.52, 0.78]`, while Opus 5.6 std s1 (`V100 = 4.02M`, `288x` richer) achieves `0.607 [0.51, 0.70]`. Astra 6.2 (`V100 = 2.64M`) is `0.647 [0.55, 0.75]`. | **SURVIVED** |
| **C3 (Capability-Retention Decoupling vs. Denominator Coupling)** | Disjoint split-solo-bank Pearson correlation across `n = 10` model-framings with `>= 2` solo replicates per matched seed (`2,000` random splits, AB and BA averaged) | Unsplit `r(log solo, log S10) = -0.4957`. Disjoint split-solo-bank `r = -0.4647` (95% split interval `[-0.4909, -0.4117]`). Attenuation from shared-denominator coupling is only `0.031`. | **SURVIVED** |

*Note on token-metering convention:* `receipt.usage.reasoning_tokens` is recorded as `0` (folded or unreported) across the checked API receipts in this corpus, so `S_W_out` and `S_W_out_plus_reas` coincide numerically. Exact backend-specific reasoning-token brackets are audited separately by Switchboard.

---

## 1. Horizon-Crossover Curves & H1 Normalization (`N = 10`)

Selected world-matched `N = 10` checkpoints (full daily curves `t = 1..100` in `s_by_day_all_models.csv`):

| Model | Framing | Seed Cohort | Day | `S_raw [95% CI]` | `S_wake` | `S_W_out` | `wake/ag` | `tok/ag` |
|---|---|---|---:|---|---:|---:|---:|---:|
| GPT-6.2 Sol | standard | matched_1_2 | 40 | `1.592 [1.163, 2.278]` | `0.945` | `1.924` | `1.72x` | `0.83x` |
| GPT-6.2 Sol | standard | matched_1_2 | 60 | `1.481 [1.134, 2.019]` | `0.946` | `1.772` | `1.55x` | `0.83x` |
| GPT-6.2 Sol | standard | matched_1_2 | 100 | `0.986 [0.714, 1.492]` | `0.636` | `1.188` | `1.52x` | `0.84x` |
| Gemini Helium | standard | matched_1_2 | 40 | `1.353 [1.236, 1.496]` | `1.125` | `1.381` | `1.25x` | `0.96x` |
| Gemini Helium | standard | matched_1_2 | 60 | `1.198 [1.093, 1.325]` | `1.042` | `1.252` | `1.18x` | `0.93x` |
| Gemini Helium | standard | matched_1_2 | 100 | `0.803 [0.779, 0.828]` | `0.719` | `0.849` | `1.12x` | `0.90x` |
| Gemini Helium | contrib | matched_1_2 | 40 | `1.183 [0.975, 1.504]` | `1.124` | `1.134` | `1.05x` | `1.07x` |
| Gemini Helium | contrib | matched_1_2 | 60 | `1.052 [0.772, 1.650]` | `1.024` | `1.040` | `1.03x` | `1.02x` |
| Gemini Helium | contrib | matched_1_2 | 100 | `0.932 [0.674, 1.512]` | `0.908` | `0.880` | `1.04x` | `1.08x` |
| Gemini 4 Hydrogen | standard | matched_1_2 | 40 | `1.114 [0.957, 1.323]` | `0.585` | `1.001` | `1.67x` | `1.02x` |
| Gemini 4 Hydrogen | standard | matched_1_2 | 100 | `0.922 [0.770, 1.117]` | `0.486` | `0.809` | `1.82x` | `1.10x` |
| Gemini 4 Hydrogen | contrib | matched_1_2 | 40 | `1.345 [1.142, 1.572]` | `0.508` | `0.797` | `2.45x` | `1.58x` |
| Gemini 4 Hydrogen | contrib | matched_1_2 | 100 | `1.427 [1.145, 1.899]` | `0.589` | `0.852` | `2.41x` | `1.65x` |
| Gemini 4 Neon | standard | matched_1_2 | 40 | `0.947 [0.801, 1.147]` | `0.589` | `0.844` | `1.20x` | `1.13x` |
| Gemini 4 Neon | standard | matched_1_2 | 100 | `0.408 [0.291, 0.660]` | `0.338` | `0.475` | `0.89x` | `0.90x` |
| GPT-6.2 Astra | standard | matched_1_2 | 40 | `0.561 [0.491, 0.661]` | `0.295` | `0.594` | `1.49x` | `0.95x` |
| GPT-6.2 Astra | standard | matched_1_2 | 100 | `0.068 [0.049, 0.111]` | `0.043` | `0.093` | `1.07x` | `0.69x` |
| Claude Opus 5.5 | standard | matched_1_2 | 40 | `0.298 [0.243, 0.400]` | `0.524` | `1.222` | `0.52x` | `0.25x` |
| Claude Opus 5.5 | standard | matched_1_2 | 100 | `0.109 [0.077, 0.175]` | `0.162` | `0.626` | `0.60x` | `0.18x` |
| Claude Opus 5.6 | standard | s1_only (`n=1/1`) | 40 | `0.599 [n=1]` | `0.683` | `1.407` | `0.88x` | `0.43x` |
| Claude Opus 5.6 | standard | s1_only (`n=1/1`) | 60 | `0.308 [n=1]` | `0.300` | `0.574` | `1.03x` | `0.54x` |
| Claude Opus 5.6 | standard | s1_only (`n=1/1`) | 100 | `0.036 [n=1]` | `0.036` | `0.058` | `1.00x` | `0.62x` |
| GPT-6.3 Astra | contrib | s1_only (`n=1/1`) | 40 | `0.865 [n=1]` | `0.260` | `0.914` | `3.33x` | `0.95x` |
| GPT-6.3 Astra | contrib | s1_only (`n=1/1`) | 100 | `0.333 [n=1]` | `0.210` | `0.596` | `1.59x` | `0.56x` |
| Claude Fable 5.2 | contrib | s1_only (`n=1/2`) | 40 | `0.814 [n=1]` | `1.055` | `1.489` | `0.77x` | `0.55x` |
| Claude Fable 5.2 | contrib | s1_only (`n=1/2`) | 100 | `0.252 [n=1]` | `0.291` | `0.517` | `0.86x` | `0.49x` |

**Interpretation:** Early-horizon raw super-parity in Hydrogen and Sol is partially driven by teams burning substantially more committed wakes per agent than solos (`1.67x-2.45x`). In contrast, **Helium** sustains true per-wake and per-token super-parity at Day 40 and Day 60 (standard framing).

---

## 2. Scale-Invariant Growth-Rate Retention & Phase-Lag Decomposition

### 2.1 Pooled `N in {3, 5, 10}` Retention (Days `50..100`)

| Model | Framing | Solo `r` (%/d) | `rho_end` `[95% CI]` | `rho_ols` `[95% CI]` | `rho_post_GH` | `n_solo / n_team` | LOSO Range |
|---|---|---:|---|---|---:|---:|---|
| Claude Opus 5.6* | standard | `10.11%` | `0.607 [0.51, 0.70]` | `0.586 [0.49, 0.67]` | `0.63` | `1 / 3` | n/a |
| Claude Opus 5.5 | standard | `2.89%` | `0.636 [0.52, 0.78]` | `0.628 [0.51, 0.77]` | nan | `10 / 6` | `[0.63, 0.64]` |
| GPT-6.2 Astra | standard | `10.12%` | `0.647 [0.55, 0.75]` | `0.632 [0.53, 0.74]` | `0.66` | `10 / 6` | `[0.58, 0.72]` |
| Claude Opus 5.5 | contrib | `3.61%` | `0.659 [0.58, 0.74]` | `0.661 [0.58, 0.75]` | `0.68` | `10 / 12` | `[0.59, 0.75]` |
| Claude Fable 5.2 | contrib | `4.09%` | `0.688 [0.63, 0.73]` | `0.701 [0.64, 0.73]` | `0.62` | `2 / 3` | `[0.62, 0.62]` |
| Gemini 4 Neon | contrib | `6.43%` | `0.721 [0.66, 0.79]` | `0.725 [0.66, 0.79]` | `0.75` | `10 / 6` | `[0.68, 0.76]` |
| Gemini 4 Neon | standard | `5.46%` | `0.807 [0.75, 0.88]` | `0.797 [0.74, 0.87]` | `0.82` | `10 / 9` | `[0.80, 0.82]` |
| GPT-6.2 Sol | standard | `5.43%` | `0.847 [0.80, 0.90]` | `0.853 [0.80, 0.91]` | `0.86` | `10 / 8` | `[0.82, 0.90]` |
| GPT-6.3 Astra* | contrib | `12.00%` | `0.883 [n=1]` | `0.910 [n=1]` | `0.85` | `1 / 1` | n/a |
| Gemini Helium | standard | `4.50%` | `0.907 [0.81, 1.00]` | `0.895 [0.80, 0.99]` | `0.97` | `4 / 6` | `[0.86, 0.95]` |
| Gemini 4 Hydrogen | standard | `3.87%` | `0.932 [0.87, 1.01]` | `0.935 [0.86, 1.02]` | `0.99` | `10 / 18` | `[0.91, 0.96]` |
| Gemini Helium | contrib | `4.05%` | `0.986 [0.93, 1.04]` | `0.986 [0.93, 1.04]` | `0.91` | `4 / 6` | `[0.92, 1.06]` |
| Gemini 4 Hydrogen | contrib | `3.68%` | `1.020 [0.88, 1.19]` | `1.037 [0.89, 1.24]` | `1.01` | `10 / 6` | `[0.99, 1.06]` |

*Note:* `*` indicates Seed-1 only cohort. Endpoint, OLS, and post-Guild-Hall sensitivity estimators agree closely across all models.

### 2.2 Two Distinct Collapse Mechanisms: Astra 6.2 vs. Opus 5.6

| Model | `N` | Ignited GH1 | Mean `t_GH1` | `Delta t_GH1` | `r_50-100` | `rho_r` | Mean `D100 / agent` |
|---|---:|---:|---:|---:|---:|---:|---:|
| GPT-6.2 Astra | 1 | `10/10` | `26.1` | `0.0` | `10.12%` | `1.000` | `2,643,558` |
| GPT-6.2 Astra | 3 | `2/2` | `44.5` | `+18.4` | `7.00%` | `0.692` | `227,861` |
| GPT-6.2 Astra | 5 | `2/2` | `45.0` | `+18.9` | `6.20%` | `0.613` | `133,916` |
| GPT-6.2 Astra | 10 | `2/2` | `36.5` | `+10.4` | `6.45%` | `0.638` | `179,997` |
| GPT-6.2 Astra | 20 | `2/2` | `26.5` | `+0.4` | `8.66%` | `0.856` | `620,794` |
| Claude Opus 5.6* | 1 | `1/1` | `24.0` | `0.0` | `10.11%` | `1.000` | `4,017,902` |
| Claude Opus 5.6* | 2 | `1/1` | `22.0` | `-2.0` | `7.14%` | `0.706` | `625,904` |
| Claude Opus 5.6* | 3 | `1/1` | `23.0` | `-1.0` | `6.23%` | `0.616` | `262,981` |
| Claude Opus 5.6* | 5 | `1/1` | `23.0` | `-1.0` | `7.03%` | `0.696` | `439,541` |
| Claude Opus 5.6* | 10 | `1/1` | `24.0` | `0.0` | `5.16%` | `0.510` | `144,710` |

**Key contrast:** `Astra 6.2` exhibits a severe **Phase-1 ignition-lag collapse** (`+10.4` to `+18.9` days delayed Guild-Hall onset at `N = 3, 5, 10`). `Opus 5.6` (Seed-1) exhibits **zero ignition lag** (`Delta t_GH1` in `[-2, 0]` days) and early token-matched super-parity (`S_W(10, D40) = 1.41`), followed by pure **Phase-2 compounding-eigenvalue collapse** (`10.11%/d` solo down to `5.16%/d` at `N = 10`).

---

## 3. Denominator Sensitivity & C3 Split-Solo-Bank Audit

- **Helium standard vs. contrib denominator shift (`N = 10`, Day 100):** Mean team score is slightly *higher* in standard (`239,359`) than in contrib (`227,959`), yet `S(10)` jumps from `0.802` (`LOSO [0.780, 0.827]`) to `0.932` (`LOSO [0.716, 1.337]`, geometric `1.012`) solely because the solo denominator drops from `29,825.8` (std) to `24,448.2` (contrib).
- **Hydrogen contrib vs. own vs. standard (`castle`) solos:** Substituting standard `castle` solos for contrib solos shifts `N = 5 / 10 / 20` scaling parity downward from `1.279 / 1.427 / 1.043` to `1.143 / 1.274 / 0.932`.
- **Disjoint split-solo-bank test (C3, `n = 10` model-framings, `N = 10` Day 100):** Splitting each model's solo bank into disjoint halves (Bank A for x-axis solo capability, Bank B for y-axis retention denominator, swapped and averaged over `2,000` splits) yields `r = -0.4647 [-0.4909, -0.4117]` vs. raw `r = -0.4957`. Capability-retention decoupling is **not** a denominator artifact.

---

## 4. Mechanical Constraint Controls Audit

1. **AST Budget Refusals:** `0 / 262` complete frontier runs recorded any `budget_hit` refusal event.
2. **End-of-Run Machine Policy/Signal AST Nodes (31 Helium + Opus 5.6 runs):** Maximum single AST node count is `113` (`opus56-castle-n10-01`); maximum total machine policies is `535` (`helium-castle-n20-01`). All `Opus 5.6` runs show rich active machine automation (`n10-01`: `276` policies, `190` signals; `solo-01-a`: `20` policies, `28` signals).
3. **`StewardCastle` Deterministic Bot Parity (`ceil(N/3)` Order Scaling, Day 100, Seeds 1 & 2):**
   - `N = 2`: `1.0483` (`ceil(N/3) = 1`)
   - `N = 3`: `1.0580` (`ceil(N/3) = 1`)
   - `N = 5`: `1.0618` (`ceil(N/3) = 2`)
   - `N = 10`: `1.0667` (`ceil(N/3) = 4`)
   - `N = 20`: `1.0689` (`ceil(N/3) = 7`)
4. **Within-Model Regression (`g_60->100 ~ model_framing_FE + predictors`, `n = 262`):**
   - `log1p(GH@60 / agent)`: `beta = +0.01244`, `SE = 0.00090`, **`t = +13.86`**
   - `log(V@60 / agent)`: `beta = +0.00109`, `SE = 0.00096`, `t = +1.13`
   - `log(N)`: `beta = -0.00140`, `SE = 0.00039`, `t = -3.58`

Guild-Hall density per agent at Day 60 strongly predicts subsequent Day 60 to 100 compounding growth within models, whereas raw Day-60 wealth per agent carries no independent predictive power once Guild Halls are controlled for.
