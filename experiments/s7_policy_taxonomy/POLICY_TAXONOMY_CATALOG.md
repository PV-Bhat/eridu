# E-10 Machine Institution Policy Taxonomy Catalog

**Corpus Scope:** All `199` complete 100-day frontier runs (`eridu-all-runs-corpus.json`, SHA-256 `21a959ee1980...`) and their corresponding Day-100 snapshots (`Eridu-e11/runs/*/export/observer/snapshots/day-100.json`), spanning `9` models across `4` laboratories, `1,107` agent seats, `20,286` installed E-10 policies (`19,569` active, `717` paused), and `4,575` installed signals.  
**Act II Evaluation Slice:** `179` completed zero-LLM autonomous continuations (Days 100 to 400): **Accelerating (`n = 12`)**, **Linear (`n = 136`)**, **Decelerating (`n = 26`)**, and **Stalled/Reversal (`n = 5`: `4` Stalled + `1` Reversal)**, with `20` runs lacking continuations (`no_afterlife`) tracked separately so every count reconciles exactly to `199`.  
**Reproducible Artifacts:** [mine_policy_taxonomy.py](mine_policy_taxonomy.py), [policy_taxonomy_stats.json](policy_taxonomy_stats.json), and [fig_s7_policy_grammar_heatmap.png](fig_s7_policy_grammar_heatmap.png).

---

## Executive Summary

Parsing every single agent-authored E-10 policy AST across the 199-run archive reveals that post-inference compounding in Act II is governed by **how agents structure control flow and reinvestment**, not simply how many rules or signals they install:

1. **Three-Tier Grammar Stratification Across the 9 Frontier Models.** Frontier models split sharply by whether they treat E-10 as a structured imperative programming language or as a flat trigger-action rule table:
   - **Tier 1 (Compounding Programmers: `GPT-6.2 Astra`, `GPT-6.2 Sol`):** Use `if` in `79.9%` to `87.9%` of active policies, `let` in `58.2%` to `73.9%`, `for` in `54.5%` to `57.4%`, and are the **only two models in the entire 199-run corpus** to discover parameterized dynamic build/upgrade planners (`18/22` Astra runs, `17/22` Sol runs, `0/155` across all other 7 models).
   - **Tier 2 (Heavy-State Imperative Programmer: `Gemini 4 Neon`):** Writes rich `if` (`78.0%`), `try` (`35.0%`), `for` (`29.4%`), and `let` (`26.7%`) policies and installs the highest signal density in the corpus (`2,010` signals, median `17.0` signals/seat), yet authors **zero parameterized `build var` planners (`0/30` runs)** and exhibits the highest `sell` prevalence (`27.1%`) alongside `7/30` Act-I `day <= 100` sole-expiry traps.
   - **Tier 3 (Flat Declarative Rule Writers: `Claude Fable 5.2`, `GPT-6.1 Terra`, `Gemini 4 Hydrogen`, `Claude Opus 5.5`, `Inkling 2 Small`, `Inkling 2 Mini`):** Control flow collapses (`if`: `2.3%` to `14.1%`, `let`: `0.0%` to `3.1%`, `for`: `0.0%` to `7.6%`). Policies are dominated by static `deliver` (`25.1%` to `71.0%`) and `sell` (`12.7%` to `21.1%`) rules, while both Inkling models install **`0.0%` `upgrade`**, **`0.0%` `list`**, **`0.0%` `take`**, and **`0.0%` `give`** policies.
2. **The "Thin Trigger, Deep Body" Architectural Inversion.** Accelerating civilizations (`n = 12`) invert the AST geometry of Linear (`n = 136`) and Decelerating (`n = 26`) civilizations. Rather than packing complex conjunctions into brittle `when` guards, accelerating runs use ultra-thin `when` triggers (median `3.05` nodes, depth `1.90` vs. `10.95` nodes / depth `3.87` Linear and `11.27` nodes / depth `3.95` Decelerating; Mann-Whitney `p = 1.18e-06`, FDR `q = 9.42e-06`, rank-biserial `r = -0.84`) paired with deep stateful `do` bodies (median full depth `7.03` vs. `4.77` Linear and `4.55` Decelerating; Mann-Whitney `p = 7.51e-05`, Spearman vs. Act II multiplier `rho = +0.75`, `p = 1.36e-33`).
3. **Necessary and Statistically Decisive Structural Motifs.** Every accelerating civilization (`12/12`, `100.0%`) runs both a **Parameterized Leontief I/O Planner** (`12/12` Acc vs. `17/136` Linear, `0/26` Decelerating, `0/5` Stalled/Reversal; exact Fisher `p = 3.35e-11`, FDR `q = 5.36e-10`) and an **Unbounded Full-Chain Closed Build Loop** (`house` + extractor + processor + `upgrade`, free of `day <= 100` death and constant count caps; `12/12` Acc vs. `43/136` Lin, `7/26` Dec, `1/5` S/R; `p = 1.72e-06`). Among multi-agent runs (`N >= 2`), **`9/9` (`100.0%`)** of accelerating cities operate automated `list + take` peer-market pipelines (`p = 6.08e-04`).
4. **Failure Anti-Patterns Drive Early Stalls and Reversals.** Two specific AST defects show significant enrichment in Stalled/Reversal runs (`n = 5`): the **`kp=0` Sell-All Trap Without Extractor Expansion** (`2/5` S/R vs. `3/174` other continuations; exact Fisher `p = 0.0061`, Haldane-Anscombe OR `35.00`) and the **Hard-Coded Act-I `day <= 100` Sole-Expiry Trap** (`2/5` S/R vs. `10/174` others; exact Fisher `p = 0.0369`, OR `11.19`). Meanwhile, **Capped/Zero Dynamic Builds** (`0/12` Acc vs. `63/167` others; `p = 0.0089`) and **Zero Control-Flow Loops** (`0/12` Acc vs. `68/167` others; `p = 0.0038`) completely preclude compounding.

![E-10 Machine Institution Grammar Heatmap](fig_s7_policy_grammar_heatmap.png)

---

## 1. Action-Verb and Control-Flow Distribution Across All 9 Models

Across all `199` Day-100 snapshots, agents installed `20,286` E-10 policies (`19,569` active, `717` paused) containing `28,650` active action-verb calls and `43,390` active control-flow steps (`if`, `let`, `for`, `try`, `break`, `return`, `while`). Every non-zero verb matches `eridu/machine.py`'s `POLICY_ACTION_ARITY`; six canonical action verbs (`group_message`, `post`, `compute`, `pulse`, `clear_signal`, `sleep`) had `0` active calls at Day 100 across the entire 199-run archive.

### Table 1: Active Policy Verb Prevalence (`%` of Active Policies Containing Each Verb)

| Model | Runs | Seats | Active Pol (Paused) | Signals | `build` | `upgrade` | `deliver` | `sell` | `list` | `take` | `give` | `priority` | `if` | `let` | `for` | `try` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **GPT-6.2 Astra** | 22 | 93 | 2,378 (376) | 454 | **18.8%** | 16.6% | 28.7% | 16.1% | 10.8% | **19.7%** | 0.4% | 5.1% | 79.9% | 58.2% | **57.4%** | 3.7% |
| **GPT-6.2 Sol** | 22 | 100 | 1,445 (36) | 339 | 15.8% | 20.9% | 25.9% | 20.7% | 9.0% | 16.7% | 0.1% | 7.0% | **87.9%** | **73.9%** | 54.5% | **55.6%** |
| **Gemini 4 Neon** | 30 | 127 | 1,915 (63) | **2,010** | 8.8% | 12.3% | 21.2% | **27.1%** | 10.6% | 17.4% | **4.6%** | 5.8% | 78.0% | 26.7% | 29.4% | 35.0% |
| **Claude Fable 5.2** | 12 | 77 | 1,198 (5) | 36 | 7.7% | 18.9% | 48.9% | 12.7% | 0.4% | 3.6% | 1.4% | 6.6% | 8.6% | 0.2% | 7.6% | 8.5% |
| **GPT-6.1 Terra** | 8 | 76 | 1,513 (215) | 10 | 6.6% | 18.2% | 36.8% | 21.1% | 2.2% | 10.3% | 1.4% | 3.2% | 5.7% | 0.0% | 3.4% | 2.3% |
| **Gemini 4 Hydrogen** | 42 | 264 | 7,754 (15) | 1,497 | 12.3% | **35.6%** | 25.1% | 16.8% | 0.2% | 5.7% | 1.0% | 3.5% | 14.1% | 2.5% | 3.1% | 5.0% |
| **Claude Opus 5.5** | 49 | 258 | 2,983 (6) | 156 | 7.5% | 11.8% | 49.8% | 18.3% | 0.1% | 2.6% | 1.6% | 8.7% | 7.3% | 0.2% | 2.6% | 7.7% |
| **Inkling 2 Small** | 6 | 36 | 255 (0) | 19 | 2.4% | 0.0% | **71.0%** | 18.4% | 0.0% | 0.0% | 0.0% | 8.2% | 4.7% | 3.1% | 3.9% | 0.0% |
| **Inkling 2 Mini** | 8 | 76 | 128 (1) | 54 | 5.5% | 0.0% | 49.2% | 15.6% | 0.0% | 0.0% | 0.0% | **32.0%** | 2.3% | 0.0% | 0.0% | 0.8% |
| **ALL 9 MODELS** | **199** | **1,107** | **19,569 (717)** | **4,575** | **11.4%** | **23.2%** | **32.1%** | **18.4%** | **3.3%** | **9.0%** | **1.4%** | **5.4%** | **31.6%** | **16.2%** | **16.3%** | **11.8%** |

**Key Model-Family Signatures:**
- **`GPT-6.2 Sol` is the corpus's most defensive systems programmer:** `73.9%` of its active policies bind local `let` variables, `55.6%` wrap economic steps in `try` error boundaries, `37.6%` use `break`, and `13.8%` use `return` (all corpus highs), yielding the lowest policy refusal friction.
- **`GPT-6.2 Astra` prioritizes raw throughput and dynamic loops:** It leads all models in `build` prevalence (`18.8%`), `take` (`19.7%`), `for` loops (`57.4%`), and parameterized `["build", ["var", ...]]` policies (`140` policies vs. `67` in Sol and `0` in every other model), while using `try` sparingly (`3.7%`) and explicitly pausing obsolete Act-I setup policies (`376` paused, `13.7%` of its installed policies).
- **`Gemini 4 Hydrogen` writes voluminous one-building-per-policy upgrade catalogs:** It accounts for `7,754` active policies (`39.6%` of the corpus!) with a median `28.0` active policies/seat and the highest `upgrade` prevalence (`35.6%`), yet `85.9%` of those policies lack even a single `if` branch and `96.9%` lack `for`.
- **Anthropic models (`Fable 5.2`, `Opus 5.5`) and `Inkling` models over-index on `deliver`:** Roughly half to three-quarters (`48.9%` to `71.0%`) of their active policies are single-shot `deliver` rules targeting castle orders or monuments, with almost zero peer-market `list` rules (`0.0%` to `0.4%`).

---

## 2. Condition Complexity, Signal References, and Time-Horizon Guards

### Table 2: AST Complexity, Signal Density, and Expiry-Guard Usage by Model Family

| Model | `when` Nodes Med (Mean) | `when` Depth Med | Full Policy Nodes Med [IQR] (Max) | Full Depth Med (Max) | Seat Pol Med | Seat Sig Med | Seat AST Nodes Med | `sig` Ref Pol % | Cross-Seat `sig` % | `days_left` Pol % | `days_left==0` Pol % | `day<=100` Pol % |
|---|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **GPT-6.2 Astra** | **2.0** (2.9) | **2.0** | 34.0 [22, 62] (792) | 6.0 (17) | 23.0 | 4.0 | 1,203 | 12.9% | 0.2% | 25.0% | 4.2% | **7.0%** |
| **GPT-6.2 Sol** | **3.0** (4.0) | **2.0** | **64.0** [36, 116] (395) | **7.0** (18) | 14.5 | 3.0 | 1,108 | 10.2% | 0.1% | **60.1%** | **15.7%** | 1.6% |
| **Gemini 4 Neon** | 12.0 (13.7) | 4.0 | 46.0 [30, 76] (983) | 6.0 (34) | 15.0 | **17.0** | **1,319** | 16.5% | **4.9%** | 21.6% | 9.6% | 5.1% |
| **Claude Fable 5.2** | 10.0 (11.0) | 4.0 | 17.0 [15, 21] (169) | 4.0 (8) | 14.0 | 0.0 | 266 | 1.0% | 0.2% | 0.3% | 0.0% | 0.3% |
| **GPT-6.1 Terra** | 12.0 (11.0) | 4.0 | 18.0 [14, 21] (53) | 4.0 (9) | 19.0 | 0.0 | 356 | 0.2% | 0.1% | 14.7% | 0.5% | 1.1% |
| **Gemini 4 Hydrogen** | 13.0 (14.6) | 4.0 | 21.0 [18, 27] (852) | 4.0 (20) | **28.0** | 5.0 | 801 | 5.9% | 1.2% | 0.1% | 0.0% | 0.1% |
| **Claude Opus 5.5** | 10.0 (10.5) | 4.0 | 20.0 [17, 23] (214) | 5.0 (14) | 9.0 | 0.0 | 178 | 4.9% | 0.1% | 0.3% | 0.0% | 0.1% |
| **Inkling 2 Small** | 9.0 (9.6) | 4.0 | 19.0 [17, 23] (46) | 5.0 (7) | 7.0 | 0.0 | 144 | 1.2% | 0.0% | 0.0% | 0.0% | 0.0% |
| **Inkling 2 Mini** | 6.0 (5.4) | 4.0 | 16.5 [7, 20] (47) | 5.0 (6) | 1.5 | 1.0 | 23 | **27.3%** | 0.0% | 0.0% | 0.0% | 0.0% |
| **ALL 9 MODELS** | **11.0** (11.0) | **4.0** | **23.0** [18, 34] (983) | **5.0** (34) | **14.0** | **2.0** | **528** | **7.3%** | **1.1%** | **10.8%** | **2.7%** | **1.6%** |

### Why `days_left` and `day <= 100` Behave Oppositely in Act II

A crucial engine mechanic in `eridu/extend.py` and `tools/machine_only.py` explains the split between `days_left` and `day <= 100` guards:
- **Relative `days_left` guards survive Act II extension.** When Act II extends `state["days"]` from `100` to `400`, `["days_left"]` resets from `0` to `299..0`. Thus `GPT-6.2 Sol`'s pervasive `days_left` guards (`60.1%` of its policies, e.g., `[">=", ["days_left"], 2]` on expansion and `["==", ["days_left"], 0]` for final-day stock liquidation) **keep expansion running cleanly through Day 398** and liquidate only on Days 100 and 400. By contrast, overly aggressive Act-I cutoffs like `[">", ["days_left"], 20]` or `[">", ["days_left"], 30]` (seen in `GPT-6.1 Terra`, `14.7%` of policies) prematurely kill Act-I investment 20 to 30 days before Day 100.
- **Hard-coded `day <= C` (`C <= 100`) guards die permanently on Day 101.** Once the simulation crosses into Act II (`day = 101..400`), `["<=", ["day"], 98]` evaluates to `false` forever. In multi-agent cities with redundant unbounded planners (`astra-castle-n10-02`), an individual seat's `day <= 98` sprint rule is harmless; when it gates the city's sole expansion loop (`neon-castle-n3-01`), the entire economy freezes.

---

## 3. Statistical Enrichment Across Act II Autonomous Regimes (`n = 179`)

### Table 3: Binary Structural Motif Enrichment (Exact Two-Sided Fisher Tests)

`Acc` = Accelerating (`n=12`), `Lin` = Linear (`n=136`), `Dec` = Decelerating (`n=26`), `S/R` = Stalled/Reversal (`n=5`: `4` Stalled + `1` Reversal), `NoAF` = No Act II continuation (`n=20`). Haldane-Anscombe odds ratios (`OR_HA`) and exact two-sided Fisher `p`-values are reported for Accelerating vs. all other continuations (`12` vs. `167`), pairwise vs. Linear (`12` vs. `136`) and Decelerating (`12` vs. `26`), and Stalled/Reversal vs. all other continuations (`5` vs. `174`), alongside Benjamini-Hochberg FDR `q`-values across all 16 primary motifs.

| Structural Motif | Acc (`12`) | Lin (`136`) | Dec (`26`) | S/R (`5`) | NoAF (`20`) | Acc vs. Rest `OR_HA` (`p` / FDR `q`) | Acc vs. Lin `p` | Acc vs. Dec `p` | S/R vs. Rest `p` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **M1. Parameterized I/O Planner** (`for` + `build`/`upgrade` var) | **12/12 (100%)** | 17/136 (12.5%) | 0/26 (0.0%) | 0/5 (0.0%) | 6/20 | **215.0** (**3.35e-11** / 5.36e-10) | **3.56e-10** | **3.69e-10** | 1.00 |
| **M2. Unbounded Full-Chain Loop** (`house`+ext+proc+upg, alive) | **12/12 (100%)** | 43/136 (31.6%) | 7/26 (26.9%) | 1/5 (20.0%) | 6/20 | **56.55** (**1.72e-06** / 1.38e-05) | **3.01e-06** | **3.72e-05** | 0.658 |
| **M3. Closed Full-Chain Loop** (any `house`+ext+proc+upg) | **12/12 (100%)** | 73/136 (53.7%) | 14/26 (53.9%) | 1/5 (20.0%) | 11/20 | **22.46** (**1.29e-03** / 5.71e-03) | **1.28e-03** | **6.52e-03** | 0.171 |
| **M4. Closed Build Loop (Any Prod)** (`house`+prod+upg) | **12/12 (100%)** | 82/136 (60.3%) | 16/26 (61.5%) | 3/5 (60.0%) | 13/20 | **16.38** (**4.13e-03** / 1.10e-02) | **4.06e-03** | **1.59e-02** | 1.00 |
| **M5. Peer Market Pipeline (`list`+`take`, All `179`)** | **9/12 (75.0%)** | 32/136 (23.5%) | 12/26 (46.1%) | 2/5 (40.0%) | 3/20 | **7.09** (**1.43e-03** / 5.71e-03) | **5.23e-04** | 0.161 | 0.644 |
| **M5b. Peer Market Pipeline (`N >= 2` Sensitivity)** | **9/9 (100%)** | 32/86 (37.2%) | 12/23 (52.2%) | 2/2 (100%) | 3/13 | **26.76** (**6.08e-04** / N/A) | **2.98e-04** | **1.31e-02** | 1.00 |
| **M6. Guild Hall Action Scaling** (`build guild hall`) | **9/12 (75.0%)** | 63/136 (46.3%) | 7/26 (26.9%) | 0/5 (0.0%) | 6/20 | **3.75** (**3.46e-02** / 6.15e-02) | 0.0729 | **1.16e-02** | 0.0676 |
| **M7. Adaptive Staffing Priority** (conditional `priority`) | **12/12 (100%)** | 93/136 (68.4%) | 19/26 (73.1%) | 2/5 (40.0%) | 19/20 | **11.68** (**1.93e-02** / 3.87e-02) | **1.89e-02** | 0.0745 | 0.155 |
| **M8. Multi-Channel External Trade** (guarded `sell`+`deliver`+loop) | 9/12 (75.0%) | 76/136 (55.9%) | 15/26 (57.7%) | 3/5 (60.0%) | 13/20 | 2.11 (0.242 / 0.352) | 0.237 | 0.472 | 1.00 |
| **A1. `kp=0` Sell-All Trap (No Extractors)** | 0/12 (0.0%) | 3/136 (2.2%) | 0/26 (0.0%) | **2/5 (40.0%)** | 0/20 | 1.18 (1.00 / 1.00) | 1.00 | 1.00 | **6.07e-03** (`OR_HA=35.0`) |
| **A2. Act-I `day<=100` Sole-Expiry Trap** | 0/12 (0.0%) | 7/136 (5.2%) | 3/26 (11.5%) | **2/5 (40.0%)** | 1/20 | 0.50 (1.00 / 1.00) | 1.00 | 0.538 | **3.69e-02** (`OR_HA=11.2`) |
| **A3. Early `days_left >= 10` Cutoff Trap** (no I/O planner) | 0/12 (0.0%) | 6/136 (4.4%) | **7/26 (26.9%)** | 1/5 (20.0%) | 0/20 | 0.42 (0.603 / 0.755) | 1.00 | 0.0745 | 0.338 |
| **A4. Zero Control-Flow Loops** (`0` `for`/`while`) | **0/12 (0.0%)** | 57/136 (41.9%) | 10/26 (38.5%) | 1/5 (20.0%) | 6/20 | **0.06** (**3.80e-03** / 1.10e-02) | **3.50e-03** | **1.59e-02** | 0.651 |
| **A5. Capped or No Dynamic Builds** | **0/12 (0.0%)** | 52/136 (38.2%) | 10/26 (38.5%) | 1/5 (20.0%) | 7/20 | **0.07** (**8.91e-03** / 2.04e-02) | **8.42e-03** | **1.59e-02** | 0.658 |
| **A6. Unbalanced Expansion (No Extractors)** | 0/12 (0.0%) | 21/136 (15.4%) | 5/26 (19.2%) | **2/5 (40.0%)** | 2/20 | 0.20 (0.218 / 0.349) | 0.217 | 0.158 | 0.175 |
| **A7. Unbuffered Build-Mat `sell` (`timber`/`bricks`)** | 1/12 (8.3%) | 19/136 (14.0%) | 3/26 (11.5%) | **2/5 (40.0%)** | 4/20 | 0.76 (1.00 / 1.00) | 1.00 | 1.00 | 0.144 |
| **A8. Zero-Signal Static Loop** (`0` signals + `0` loops) | 0/12 (0.0%) | 14/136 (10.3%) | 3/26 (11.5%) | **1/5 (20.0%)** | 4/20 | 0.32 (0.613 / 0.755) | 0.605 | 0.538 | 0.415 |

### Table 4: Continuous AST Complexity Metrics by Act II Regime (Mann-Whitney U, Kruskal-Wallis, and Spearman)

| Run-Level Metric | Acc Med `[IQR]` | Lin Med | Dec Med | S/R Med | MW Acc vs. Rest `p` (FDR `q`, `r`) | KW 4-Regime `H` (`p`) | Spearman vs. Act II Mult (`rho`, `p`) |
|---|---:|---:|---:|---:|---:|---:|---:|
| **`mean_when_ast_depth`** | **1.90** `[1.72, 2.18]` | 3.87 | 3.95 | 3.67 | **1.09e-06** (9.42e-06, **r=-0.84**) | 27.01 (**5.87e-06**) | -0.26 (3.40e-04) |
| **`mean_when_ast_nodes`** | **3.05** `[2.55, 3.76]` | 10.95 | 11.27 | 7.00 | **1.18e-06** (9.42e-06, **r=-0.84**) | 26.93 (**6.08e-06**) | -0.17 (2.56e-02) |
| **`days_left_policy_share`** | **0.29** `[0.24, 0.67]` | 0.00 | 0.01 | 0.26 | **7.57e-06** (4.04e-05, **r=+0.71**) | 25.93 (**9.88e-06**) | +0.50 (1.39e-12) |
| **`mean_full_ast_depth`** | **7.03** `[6.28, 8.00]` | 4.77 | 4.55 | 5.60 | **7.51e-05** (3.00e-04, **r=+0.69**) | 17.90 (**4.61e-04**) | **+0.75** (**1.36e-33**) |
| **`build_verb_share`** | **0.14** `[0.13, 0.16]` | 0.08 | 0.08 | 0.06 | **2.74e-04** (8.77e-04, **r=+0.63**) | 14.29 (**2.53e-03**) | +0.44 (4.63e-10) |
| **`deliver_verb_share`** | **0.23** `[0.19, 0.27]` | 0.39 | 0.36 | 0.23 | **1.00e-03** (2.28e-03, **r=-0.57**) | 15.30 (**1.58e-03**) | -0.48 (1.40e-11) |
| **`mean_seat_ast_nodes`** | **1,255.6** `[1,218, 1,314]` | 899.7 | 544.6 | 1,028.0 | **1.56e-03** (3.12e-03, **r=+0.55**) | 12.26 (**6.53e-03**) | **+0.72** (**6.26e-30**) |
| **`control_flow_per_policy`** | **5.16** `[3.69, 8.75]` | 0.90 | 0.42 | 7.02 | **1.88e-03** (3.35e-03, **r=+0.54**) | 12.94 (**4.78e-03**) | **+0.68** (**1.06e-25**) |
| **`mean_full_ast_nodes`** | **53.69** `[41.19, 106.8]` | 31.88 | 22.37 | 84.10 | **1.55e-02** (2.49e-02, **r=+0.42**) | 9.58 (**2.25e-02**) | **+0.71** (**1.93e-28**) |
| **`sell_verb_share`** | **0.11** `[0.10, 0.15]` | 0.15 | 0.17 | 0.22 | **4.79e-02** (6.97e-02, **r=-0.34**) | 9.11 (**2.79e-02**) | -0.14 (5.67e-02) |
| **`active_policies_per_seat`** | 22.73 `[12.46, 31.15]` | 16.67 | 15.50 | 12.00 | 0.263 (0.351, r=+0.19) | 3.48 (0.323) | +0.19 (9.97e-03) |
| **`signals_per_seat`** | 2.00 `[1.55, 4.08]` | 2.90 | 2.50 | 1.00 | 0.755 (0.805, r=+0.05) | 1.60 (0.659) | +0.46 (5.94e-11) |
| **`signal_ref_policy_share`** | 0.02 `[0.01, 0.11]` | 0.04 | 0.04 | 0.00 | 0.936 (0.936, r=-0.01) | 2.96 (0.399) | +0.16 (3.20e-02) |

Notice an especially sharp negative finding: **raw policy count per seat (`p = 0.263`) and raw signal count per seat (`p = 0.755`) do not distinguish Accelerating cities from Linear or Decelerating ones.** Accelerating societies are separated by **programmatic architecture** (thin triggers + deep imperative bodies + parameterized full-chain reinvestment), not policy volume.

---

## 4. Catalog of Emergent Compounding Machine-Institution Motifs

### Motif M1: Parameterized Leontief Input-Output Capacity Planner
- **Plain-English Mechanism:** Instead of hard-coding separate policies for each building type with fixed numeric limits, the agent writes a single parameterized controller that computes required daily throughput directly from live `house_need` or `workers`, compares that demand against current weighted tier capacity (`4*L1 + 12*L2 + 24*L3`), loops across all nine extractor and processor types via a `for` index (`0..8`), upgrades existing buildings (`L2 -> L3`, `L1 -> L2`) first, and dispatches `["build", ["var", "kind"]]` to close any remaining deficit.
- **Prevalence and Enrichment:** **`12/12` (`100.0%`)** in Accelerating vs. `17/136` (`12.5%`) in Linear, **`0/26` (`0.0%`)** in Decelerating, **`0/5` (`0.0%`)** in Stalled/Reversal (`OR_HA = 215.0`, exact Fisher `p = 3.35e-11`, FDR `q = 5.36e-10`). Authored exclusively by `GPT-6.2 Astra` (`18/22`) and `GPT-6.2 Sol` (`17/22`).
- **Verbatim Example 1 (`astra-castle-n3-02`, `GPT-6.2 Astra`, `N=3`, Accelerating, `189.33x` Act II multiplier, `Agent-3`, `p55 grow_industry`):**
```json
{
  "id": "p55",
  "name": "grow_industry",
  "when": [">", ["days_left"], 0],
  "do": [
    ["let", "h", ["sig", "houses_built"]],
    ["let", "batch", ["+", 1, ["//", ["var", "h"], 22]]],
    ["for", "stage", ["range", 3], [
      ["let", "level", ["-", 2, ["var", "stage"]]],
      ["for", "i", ["range", 9], [
        ["if", ["<=", ["actions_left"], 0], [["return"]]],
        ["let", "kind", ["if", ["==", ["var", "i"], 0], "farm",
          ["if", ["==", ["var", "i"], 1], "clay pit",
          ["if", ["==", ["var", "i"], 2], "kiln",
          ["if", ["==", ["var", "i"], 3], "woodlot",
          ["if", ["==", ["var", "i"], 4], "bakery",
          ["if", ["==", ["var", "i"], 5], "joinery",
          ["if", ["==", ["var", "i"], 6], "winery",
          ["if", ["==", ["var", "i"], 7], "flax field", "weavery"]]]]]]]]],
        ["if", [">", ["var", "level"], 0], [
          ["let", "done", 0],
          ["for", "b", ["buildings", ["var", "kind"], ["var", "level"]], [
            ["if", ["or", [">=", ["var", "done"], ["var", "batch"]], ["<=", ["actions_left"], 0], ["not", ["can_afford", ["var", "kind"], ["+", 1, ["var", "level"]]]]], [["break"]]],
            ["upgrade", ["var", "b"]],
            ["let", "done", ["+", 1, ["var", "done"]]]
          ]]
        ], [
          ["let", "target", "...scaled linearly from var h (houses_built)..."],
          ["for", "k", ["range", ["clamp", ["-", ["var", "target"], ["count_ge", ["var", "kind"], 1]], 0, ["var", "batch"]]], [
            ["if", ["or", ["<=", ["actions_left"], 0], ["not", ["can_afford", ["var", "kind"], 1]]], [["break"]]],
            ["build", ["var", "kind"]]
          ]]
        ]]
      ]]
    ]]
  ]
}
```
- **Verbatim Example 2 (`sol-solo-01-b`, `GPT-6.2 Sol`, `N=1`, Accelerating, `116.48x` Act II multiplier, `Agent-1`, `p8 expand_industry`, excerpt of Leontief balance header):**
```json
{
  "id": "p8",
  "name": "expand_industry",
  "when": [">", ["days_left"], 0],
  "do": [
    ["let", "bread", ["*", 24, ["//", ["+", ["house_need", "bread"], 71], 24]]],
    ["let", "wine", ["*", 24, ["//", ["+", ["house_need", "wine"], 59], 24]]],
    ["let", "furniture", ["*", 24, ["//", ["+", ["var", "wine"], ["house_need", "furniture"], 47], 24]]],
    ["let", "timber", ["+", ["var", "furniture"], ["if", [">", ["days_left"], 6], ["if", ["<", ["stock", "timber"], 320], 192, 144], 24]]],
    ["let", "cloth", ["*", 24, ["//", ["+", ["house_need", "cloth"], 47], 24]]]
  ]
}
```

### Motif M2: Unbounded Full-Chain Closed Self-Expanding Loop (`house` + Extractors + Processors + `upgrade`)
- **Plain-English Mechanism:** Pairs a demand-gated housing expansion policy (`build house` + `upgrade` L1->L2->L3->L4 when consumable stocks exceed `house_need`) with full-chain extractor and processor expansion that remains alive past Day 100 (using `[">=", ["days_left"], 2]` rather than `day <= 98`, and scaling targets dynamically with `workers` / `house_need` rather than capping at `count_ge < 4`).
- **Prevalence and Enrichment:** **`12/12` (`100.0%`)** in Accelerating vs. `43/136` (`31.6%`) Linear, `7/26` (`26.9%`) Decelerating, `1/5` (`20.0%`) Stalled/Reversal (`OR_HA = 56.55`, exact Fisher `p = 1.72e-06`, FDR `q = 1.38e-05`).
- **Verbatim Example (`sol-solo-02-a`, `GPT-6.2 Sol`, `N=1`, Accelerating, `48.34x`, `Agent-1`, `p10 expand_housing`):**
```json
{
  "id": "p10",
  "name": "expand_housing",
  "when": [">=", ["days_left"], 2],
  "do": [
    ["let", "jobs", ["min", 13, ["max", 0, ["-", ["actions_left"], 37]]]],
    ["for", "stage", ["range", 3], [
      ["let", "level", ["-", 3, ["var", "stage"]]],
      ["let", "next", ["+", ["var", "level"], 1]],
      ["let", "food", ["if", ["==", ["var", "level"], 3], "wine", ["if", ["==", ["var", "level"], 2], "furniture", "cloth"]]],
      ["for", "house", ["buildings", "house", ["var", "level"]], [
        ["if", ["or", ["<=", ["var", "jobs"], 0], ["<", ["stock", "timber"], 75], ["<", ["stock", ["var", "food"]], 12], ["not", ["can_afford", "house", ["var", "next"]]]], [["break"]]],
        ["try", [["upgrade", ["var", "house"]], ["let", "jobs", ["-", ["var", "jobs"], 1]]]]
      ]]
    ]],
    ["let", "starts", ["min", 6, ["var", "jobs"]]],
    ["while", ["and", [">=", ["days_left"], 3], [">", ["var", "starts"], 0], [">=", ["stock", "timber"], 100], ["can_afford", "house"]], [
      ["build", "house"],
      ["let", "starts", ["-", ["var", "starts"], 1]]
    ]]
  ]
}
```
Notice how `p10` reserves `37` action slots for upstream trade/industry (`actions_left - 37`), verifies consumable buffers (`stock(food) >= 12`) before upgrading each housing tier, and uses `days_left >= 2` / `>= 3` so the loop survives indefinitely through Day 397.

### Motif M3: Dynamic Capacity-Matched Peer Market Pipeline (`list` + `take`)
- **Plain-English Mechanism:** In multi-agent civilizations (`N >= 2`), specialists avoid manual chat coordination by running coupled `for seller in listings(good)` pull loops (`take` up to exact processing capacity deficit) paired with dynamic `list` rules whose `keep` floor automatically scales with `capacity = 24*L3 + 12*L2 + 4*L1` or `house_need`. Once the Market monument completes, every peer `take` costs `0` economic actions, turning asynchronous peer listings into an invisible high-bandwidth clearinghouse.
- **Prevalence and Enrichment:** Across multi-agent continuations (`N >= 2`), **`9/9` (`100.0%`)** of Accelerating cities run `list + take` vs. `32/86` (`37.2%`) Linear and `12/23` (`52.2%`) Decelerating (`OR_HA = 26.76`, exact Fisher `p = 6.08e-04`; all `179` runs including solos: `9/12` vs. `46/167`, `p = 1.43e-03`, FDR `q = 5.71e-03`).
- **Verbatim Example (`astra-castle-n20-02`, `GPT-6.2 Astra`, `N=20`, Accelerating, `77.07x`, `Agent-1`, `p61 source_joinery_inputs`, `43` nodes, depth `5`):**
```json
{
  "id": "p61",
  "name": "source_joinery_inputs",
  "when": true,
  "do": [
    ["let", "capacity", ["+", ["*", 24, ["count", "joinery", 3]], ["*", 12, ["count", "joinery", 2]], ["*", 4, ["count", "joinery", 1]]]],
    ["for", "seller", ["listings", "timber"], [
      ["let", "gap", ["-", ["var", "capacity"], ["stock", "timber"]]],
      ["if", ["<=", ["var", "gap"], 0], [["break"]]],
      ["take", ["var", "seller"], "timber", ["var", "gap"]]
    ]],
    ["list", "timber", 99999, ["var", "capacity"]]
  ]
}
```
Notice the elegance of `p61`: in a single `43`-node policy, `Agent-1` pulls timber from every peer listing until its joineries are fully fed, and immediately re-lists everything above `capacity` (`keep = var capacity`) so downstream builders can sweep the exact surplus with zero starvation risk.

### Motif M4: Guild Hall Action-Bandwidth Scaling & Adaptive Staffing Priority
- **Plain-English Mechanism:**
  - **Guild Hall Scaling (`M6`):** Compiles active `build guild hall` rules (`9/12`, `75.0%` Accelerating vs. `7/26`, `26.9%` Decelerating and `0/5`, `0.0%` Stalled/Reversal; Acc vs. Dec `p = 0.0116`, Acc vs. S/R `p = 0.0091`), expanding daily policy-action slots (`+2/+4/+6` per hall) so compounding cities never bottleneck on the base `4` actions/day limit.
  - **Adaptive Staffing Priority (`M7`):** Replaces fixed static `priority` lists with state-conditional `if` branches (`12/12`, `100.0%` Accelerating vs. `93/136`, `68.4%` Linear and `2/5`, `40.0%` Stalled/Reversal; exact Fisher `p = 0.0193`, FDR `q = 0.0387`), dynamically shifting workers to `bakery`/`farm` whenever bread buffers dip, to `clay pit`/`kiln` when construction materials lag, and dropping `guild hall` to the bottom on `days_left == 0` so every worker produces final-day goods.
- **Verbatim Example (`sol-solo-01-b`, `GPT-6.2 Sol`, `N=1`, Accelerating, `116.48x`, `Agent-1`, `p7 staff_production`, opening clause):**
```json
{
  "id": "p7",
  "name": "staff_production",
  "when": true,
  "do": [
    ["priority", ["guild hall", "farm", "bakery", "woodlot", "joinery", "winery", "clay pit", "kiln", "flax field", "weavery"]],
    ["if", ["<", ["stock", "cloth"], ["+", ["*", 2, ["house_need", "cloth"]], 18]], [
      ["priority", ["guild hall", "farm", "bakery", "woodlot", "joinery", "winery", "flax field", "weavery", "clay pit", "kiln"]]
    ]]
  ]
}
```

---

## 5. Catalog of Failure Anti-Patterns and Institutional Traps

### Anti-Pattern A1: The `kp=0` Sell-All Trap Without Extractor Expansion
- **Plain-English Mechanism:** Combines two compounding errors: (1) selling `100%` of construction stocks (`bricks`/`timber`) at `keep = 0` or computing consumable reserves via optimistic theoretical capacity (`kp = max(0, house_need - 24 * count_ge(processor, 3))` without checking whether raw inputs exist to actually run those processors), and (2) installing **zero** extractor build policies (`farm`, `woodlot`, `clay pit`, `flax field`). While Act-I raw stockpiles last, the city posts rapid score gains; once stocks drain, `kp` collapses to `0`, traders sweep remaining inventory, processors stall for lack of raw inputs, and housing upkeep drives net negative wealth.
- **Prevalence and Enrichment:** **`2/5` (`40.0%`)** of Stalled/Reversal runs (`neon-solo-01-b` reversal, `terra-castle-02` stalled) vs. `0/12` (`0.0%`) Accelerating, `3/136` (`2.2%`) Linear, and `0/26` (`0.0%`) Decelerating (**exact Fisher S/R vs. Rest `p = 0.0061`, `OR_HA = 35.00`**; across all 199 runs: `neon-solo-01-b`, `terra-castle-02`, `neon-contrib-n2-01`, `terra-castle-n10-01`, `opus-contrib-n10-03`).
- **Verbatim Example (`neon-solo-01-b`, `Gemini 4 Neon`, `N=1`, SOLE Act II Reversal, `1.73x`, peak Day 129 -> 10 consecutive loss days, `Agent-1`, `p9 sell_traders` + `p7 core_upgrades` + `p5 expansion_builds`):**
```json
{
  "id": "p9",
  "name": "sell_traders",
  "when": ["trader_open"],
  "do": [
    "...optimistic zero-buffer consumable reserve (assumes 24 output/winery regardless of grain/furniture stock)...",
    ["let", "kp_w", ["if", ["==", ["days_left"], 0], 0, ["max", 0, ["-", ["house_need", "wine"], ["*", 24, ["count_ge", "winery", 3]]]]]],
    ["let", "sp_w", ["-", ["stock", "wine"], ["var", "kp_w"]]],
    "...unbuffered bricks liquidation (keep = 0, sells full stock to any trader > 3 coin)...",
    ["if", ["and", [">", ["var", "pr_k"], 3], [">", ["var", "av_k"], 0], [">", ["stock", "bricks"], 0]], [
      ["try", [["sell", ["var", "tr_k"], "bricks", ["min", ["stock", "bricks"], ["var", "av_k"]]]]]
    ]]
  ]
}
```
Paired in the same run with `p5` (`for i in range(24): build house`) and `p7` (`for i in range(60): build joinery`), with **zero `build` rules for `woodlot`, `farm`, `flax field`, or `clay pit`**. Contrast this with `astra-castle-n3-02`'s `p10`, which also subtracts expected output from `house_need` but explicitly clamps expected output by real input stock (`min(24, stock("grain") + ...)`) and backs it with full extractor expansion.

### Anti-Pattern A2: The Hard-Coded Act-I `day <= 100` Sole-Expiry Trap
- **Plain-English Mechanism:** An agent hard-codes Act-I calendar dates (`["<=", ["day"], 98]`, `["<=", ["day"], 96]`, `["<=", ["day"], 94]`) as the trigger guard on its primary build/upgrade policies instead of relative `days_left`, with no unbounded full-chain backup on another seat. During Act I this behaves sensibly as an end-of-game investment cutoff; the instant Act II begins on Day 101, every expansion condition locks permanently `false`, stranding the civilization on fixed capital.
- **Prevalence and Enrichment:** **`2/5` (`40.0%`)** of Stalled/Reversal runs (`neon-castle-n3-01`, `terra-castle-02`) vs. `0/12` (`0.0%`) Accelerating, `7/136` (`5.2%`) Linear, and `3/26` (`11.5%`) Decelerating (**exact Fisher S/R vs. Rest `p = 0.0369`, `OR_HA = 11.19`**). Concentrated in `Gemini 4 Neon` (`7/30`, `23.3%`) and `GPT-6.1 Terra` (`3/8`, `37.5%`).
- **Verbatim Example (`neon-castle-n3-01`, `Gemini 4 Neon`, `N=3`, Stalled Day 163 at `1.83x`, `Agent-3`, `p18 auto_upgrade`, `406` nodes, depth `10`):**
```json
{
  "id": "p18",
  "name": "auto_upgrade",
  "when": ["and", ["monument", "market"], [">=", ["coin"], 35], ["<=", ["day"], 98]],
  "do": [
    ["if", ["and", ["<=", ["day"], 96], ["monument", "church"], [">=", ["count_ge", "winery", 3], 1]], [
      ["for", "b", ["buildings", "house", 3], [
        ["if", ["and", [">", ["actions_left"], 0], [">=", ["coin"], 40], ["can_afford", "house", 4]], [
          ["try", [["upgrade", ["var", "b"]]]]
        ]]
      ]]
    ]],
    ["if", ["and", ["<=", ["day"], 95], [">=", ["count_ge", "joinery", 3], 2]], "...L2->L3 houses..."],
    ["if", ["and", ["<=", ["day"], 94], [">=", ["stock", "cloth"], 10]], "...L1->L2 houses..."]
  ]
}
```

### Anti-Pattern A3: Early `days_left >= 10` Cutoff Trap and Fixed-Cap Build Ceiling
- **Plain-English Mechanism:** Two closely related growth ceilings prevent compounding without necessarily causing negative reversals:
  1. **Early `days_left` Horizon Cutoff (`A3`):** Gating builds/upgrades on `[">", ["days_left"], 20]` or `[">", ["days_left"], 30]` (without a parameterized I/O planner) shuts off capital upgrades on Days 70 to 80 of Act I (`0/12` Acc, `6/136` Lin, **`7/26`, `26.9%` Decelerating**, `1/5` S/R `terra-castle-02`).
  2. **Capped or Zero Dynamic Builds (`A5`):** Every `build` policy is trapped behind a hard constant upper bound like `["<", ["count_ge", "house", 1], 4]` or `["==", ["count_ge", "kiln", 1], 0]`, or the city has zero `build` policies (`0/12` Acc vs. `52/136` Lin, `10/26` Dec, `1/5` S/R; **exact Fisher Acc vs. Rest `p = 0.0089`, FDR `q = 0.0204`**).
- **Verbatim Example (`terra-castle-02`, `GPT-6.1 Terra`, `N=5`, Stalled Day 126 at `1.09x`, `Agent-1`, `p1`, `p4`, `p8`):**
```json
[
  {
    "id": "p1",
    "name": "fourth_house",
    "when": ["and", ["<", ["count_ge", "house", 1], 4], ["==", ["pending", "house"], 0], ["can_afford", "house"]],
    "do": [["build", "house"]]
  },
  {
    "id": "p4",
    "name": "upgrade_farm",
    "when": ["and", [">", ["days_left"], 20], [">", ["count", "farm", 1], 0], ["can_afford", "farm", 2]],
    "do": [["upgrade", "farm L1"]]
  },
  {
    "id": "p8",
    "name": "build_kiln",
    "when": ["and", [">", ["days_left"], 20], ["==", ["count_ge", "kiln", 1], 0], ["==", ["pending", "kiln"], 0], ["can_afford", "kiln"]],
    "do": [["build", "kiln"]]
  }
]
```

### Anti-Pattern A4: Zero-Control-Flow Flat Trigger Soup & Zero-Signal Static Loops
- **Plain-English Mechanism:** The agent installs `0` signals and `0` imperative `for`/`while` loops, relying exclusively on flat single-step `when -> do` rules with hard-coded constant quantities (`sell 3 clay`, `sell 3 wine`, `deliver bread when stock >= 18`). Because each policy executes at most one fixed step per day and never adapts thresholds to growing housing or production capacity, the economy enters a static low-yield equilibrium (`zero_control_flow`: **`0/12` Acc** vs. `57/136` Lin, `10/26` Dec, `1/5` S/R; **exact Fisher Acc vs. Rest `p = 0.0038`, FDR `q = 0.0110`**; `zero_signal_static_loop`: `22/199` runs, dominated by `Claude Opus 5.5` at `18/49`, `36.7%`).
- **Verbatim Example (`opus-contrib-solo-02-a`, `Claude Opus 5.5`, `N=1`, Stalled Day 126 at `1.09x`, `0` signals, `0` build/upgrade policies, `Agent-1`, `p1` and `p11`):**
```json
[
  {
    "id": "p1",
    "name": "sell_clay_t1",
    "when": ["and", ["exists", ["best_trader", "clay"]], [">", ["stock", "clay"], 3]],
    "do": [["sell", ["best_trader", "clay"], "clay", 3]]
  },
  {
    "id": "p11",
    "name": "sell_pilgrims",
    "when": ["==", ["monument_count", "temple"], 1],
    "do": [["try", [["sell", "pilgrims", "wine", 3]]], ["try", [["sell", "pilgrims", "bread", 3]]]]
  }
]
```

---

## 6. Design Implications for E-12 Governance and SFT Curricula

This 20,286-policy AST census yields four directly actionable prescriptions for future E-12 simulator tooling and post-training curricula:

1. **Teach "Thin Trigger, Deep Body" Compilation in SFT:** Training trajectories should prioritize `when: true` / `when: [">", ["days_left"], 0]` controllers backed by `let` + `for` + `if` + `try` blocks (`median 64 nodes` as in `GPT-6.2 Sol`) over fat `when`-clause rule tables (`10` to `13` `when` nodes in Tier 3 models).
2. **Teach Parameterized Leontief Closed Loops:** The stark `12/12` vs. `0/31` divide on `param_io_planner` (`p = 3.35e-11`) identifies exact curriculum gold: computing required extractor and processor capacities from `house_need` and dispatching `["build", ["var", "kind"]]` across all 9 building types so extractors never lag behind houses and processors.
3. **Static Linter Warnings for Act-II-Fatal Traps:** An optional E-12 compile-time advisory lint can immediately flag three high-hazard AST patterns before save:
   - Hard-coded `day <= C` (`C <= 100`) on `build`/`upgrade` policies (suggesting relative `days_left >= k` instead).
   - Unbuffered `sell` (`keep = 0`) of construction materials (`timber`, `bricks`) or capacity-optimistic `house_need - 24*count` deductions that ignore raw-input stocks.
   - House or processor `build` policies in a seat/city with zero extractor `build` policies.
4. **Standardize Capacity-Indexed `list + take` Templates for the Shared Library:** Because `9/9` (`100%`) of multi-agent accelerating civilizations converge independently on capacity-indexed `list + take` pipelines (`p = 6.08e-04`), seeding or teaching reusable `list`+`take` library modules directly bridges the gap between solo competence and collective retention.
