# OpenERiDU Scientific Release: Canonical Endpoint Dictionary (Frozen v1.0)

**Status:** FROZEN (Phase 0 by Neon Coordinator, 2026-12-23)
**Companion Manifest:** `C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\manifest.json`
**Rule:** Every worker (`Ledger`, `Clockwork`, `Census`, `Switchboard`, `Compass`), table, and figure MUST use the exact cohort definitions and mathematical formulas specified below. Never mix definitions without explicit dual labeling.

---

## 1. Canonical Population & Cohort Definitions

From `manifest.json` (`280` top-level directories under `runs/`):
- **Top-level non-run directories (`7`):** `_stopped`, `evolved_replays`, `sft_evolved_n1`, `sft_evolved_n10`, `stage_b_policyonly`, `stage_c_moe_dashboard`, `synth_v1`.
- **Top-level SQLite journals (`273`):**
  - **Complete 100-day runs (`264`):** `12` distinct requested frontier model variants across `4` labs.
    - **Cohort `v11.2-frozen` (`148` runs):** Exact frozen benchmark release in `docs/v11.2/tables/runs_master.csv`.
    - **Cohort `viewer-199` (`199` runs):** Historical corpus in `eridu-all-runs-corpus.json`.
    - **Cohort `expanded-264` (`264` runs):** All completed 100-day top-level runs (`168` standard-path / `94` contrib / `2` explicit special runs `neon-gen2-n10-s101`, `sol-policyonly-n5-01`; Ledger will flag any additional guided/library run from prompt inspection). Includes the `65` newly added runs (`26` Gemini Helium, `5` Claude Opus 5.6, `2` GPT-6.3 Astra, plus additional historical additions).
  - **Complete short smoke runs (`4`):** `hydrogen-castle-smoke-01`, `inkling-castle-smoke-01`, `inklingsmall-castle-smoke-01`, `neon-castle-smoke-01`. Always excluded from scientific analyses (note: `264 + 4 = 268` explains the `268` total completed runs count).
  - **Incomplete / paused runs (`5`):** `astra-contrib-n3-01` (D99), `fable-contrib-n2-02` (D60), `fable-contrib-n3-02` (D53), `neon-solo-01-d` (D7), `opus56-castle-n20-01` (D64). Explicitly censored; never pooled with Day-100 endpoints (may be used only in prefix/early-horizon analyses where explicitly labeled).
- **Stage B Compact-Model Confirmatory Cohort (`40` runs):** Located under `runs/stage_b_policyonly/verified_runs/` (`10` paired seeds `311..320` x `2` models [`Qwen3.5-9B`, `SmolSwarm-9B`] x `2` sizes [`N=1, N=4`]). Separate from the `264` frontier corpus.

---

## 2. Core Economic & Scaling Endpoints

### 2.1 Total Wealth ($W_t$) and Official Score ($V_t$)
- $W_t$: Total civilization wealth at end of Day $t$ = $\text{Building Book Value}_t + \text{Net Coin}_t + \text{Inventory Value}_t$ (where Net Coin = Coin + Escrow - Debt, and Inventory Value is valued at fixed reference prices in `eridu/rules.py`).
- $V_t$: Official cumulative score at Day $t$ (net of initial endowment $W_0$ where defined by engine `score`; always report exact engine `score` field from `daily_summary.json` / `run_manifest.json`).
- **Inventory-Sensitivity Valuation ($V_t^{(\alpha)}$):** For $\alpha \in \{0, 0.25, 0.50, 0.75, 1.00\}$, revalue unsold inventory at $\alpha \times \text{reference price}$. At $\alpha = 0$, this yields `score_ex_inv` ($V_t^{\text{ex-inv}}$).

### 2.2 Starting-Inventory Correction ($\Delta K_t$ vs. $X_t$)
- Legacy / preregistered Stage B ex-inventory metric:
  $$X_t = (W_t - W_0) - I_t$$
  where $I_0 = 86$ wealth units per seat (`eridu/rules.py:235`). Because $W_0$ includes $I_0$, subtracting $I_t$ without adding back $I_0$ introduces a $-86 \cdot N$ constant bias.
- **Economically Consistent Non-Inventory Capital Change ($\Delta K_t$):**
  $$\Delta K_t = (W_t - I_t) - (W_0 - I_0) = X_t + I_0 \cdot N$$
- **Rule:** For Stage B, preserve $X_t$ as the preregistered historical endpoint AND report $\Delta K_t$ as the corrected primary economic endpoint. Note that any counterfactual difference between two branches starting from the same state ($V_{\text{intact}} - V_{\text{deleted}}$) cancels $I_0 \cdot N$ identically.

### 2.3 Passive-Baseline Agency Value ($\text{AV}_N$)
- Let $V_N^{\text{passive}}(t)$ be the deterministic score of $N$ agents issuing empty replies (`""`) on the identical world seed through Day $t$ (verified as $606$ for $N=1$, $2{,}424$ for $N=4$ at Day 100; $2{,}412$ for $N=1$, $9{,}648$ for $N=4$ at Day 400).
- **Agency Value:**
  $$\text{AV}_N(t) = V_N^{\text{agent}}(t) - V_N^{\text{passive}}(t)$$
  $\text{AV}_N(t) < 0$ denotes **economically destructive agency** (actively underperforming doing nothing).

### 2.4 World-Matched Scaling Parity ($S(N, t)$ / $\sigma_{\text{raw}}(N, t)$)
- For a matched set of world seeds $\mathcal{S}$ (typically $\{1, 2\}$; explicitly state when Seed-1 only):
  $$S(N, t) = \frac{\sum_{s \in \mathcal{S}} \overline{V}_{N,s}(t)}{N \sum_{s \in \mathcal{S}} \overline{V}_{1,s}(t)}$$
  where $\overline{V}_{N,s}(t)$ is the arithmetic mean across replicates for team size $N$ on seed $s$.
- **Horizon-Indexed Curve:** Compute $S(N, t)$ for every day $t \in \{1, \dots, 100\}$ (highlighting $t \in \{20, 40, 60, 80, 100\}$) alongside the `StewardCastle` deterministic bot control.
- **Sensitivity Estimators (Mandatory in Census):** Also report (i) median-solo ratio, (ii) geometric-solo ratio, (iii) leave-one-solo-out influence, and (iv) disjoint split-solo-bank normalization to eliminate mechanical denominator coupling.

### 2.5 Scale-Invariant Growth-Rate Retention ($r(N) / r(1)$)
- For any trajectory $i$ on Days $t \in [50, 100]$ (and sensitivity window $[t_{\text{GH1}}+10, 95]$), define the daily exponential growth rate $r_i$ via OLS slope of $\ln(V_i(t) / N)$ on $t$ (or endpoint log-rate $\frac{1}{50}\ln\frac{V_i(100)}{V_i(50)}$; report both and verify concordance).
- **Growth-Rate Retention:**
  $$\rho_r(N) = \frac{\overline{r}_N}{\overline{r}_1}$$
  Pooled across $N \in \{3, 5, 10\}$ with bootstrap 95% CIs (bootstrapping runs/solos within seed, never days).
- **Guild-Hall Ignition Lag:** $\Delta t_{\text{GH1}}(N) = \overline{t}_{\text{GH1}}(N) - \overline{t}_{\text{GH1}}(1)$, where $t_{\text{GH1}}$ is the first day a civilization owns $\ge 1$ Guild Hall.

---

## 3. Effective Generated Work ($W_{\text{eff}}$) & Resource Metering

Following Zhou et al. (`PR-003`), never conflate cached prompt re-reads with newly generated work:
- **Committed Wakes:** Count of committed `wake_resolved` events (NOT raw accepted rows in `attempts`, which can overcount aborted/retried tries).
- **Effective Generated Work ($W_{\text{eff}}$):** Cumulative newly generated output + reasoning tokens across committed wakes.
  - Report separately: `input_uncached`, `input_cached`, `output_tokens`, `reasoning_tokens`, and `backend`.
  - For `agy` backend runs where reasoning-token inclusion convention is ambiguous, report bracketed inclusive/additive bounds `[W_low, W_high]`.
- **Work Efficiency:** $\eta_W = V_{100} / (W_{\text{eff}} / 1000)$ (wealth per 1k generated tokens) and $\eta_{\text{wake}} = V_{100} / \text{Committed Wakes}$.

---

## 4. Counterfactual Institutional Persistence (Act II) Endpoints

Every Act II continuation from a Day-100 snapshot to Day 400 MUST specify its **horizon-semantics condition**:
1. **`shipped_d400`:** Standard `eridu/extend.py` continuation (`days = 400`, which reopens `days_left` guards).
2. **`true_horizon`:** Hold `days_left = 0` after Day 100 (preserving the Day-100 horizon communicated to agents).
3. **`rolling_30d`:** Hold `days_left = 30` constant after Day 100 (steady-state planning horizon).
4. **`guard_neutralized`:** Replace static `day < 98/99/100` stop-guards with `true` (testing latent institutional capacity).
5. **`program_deleted`:** Exact Zero-Policy counterfactual clearing all saved executable policies, signals, machine policies/signals, pending patches, reserves, and machine plans while preserving all physical buildings, workers, coin, debt, stock, listings, escrow, castle, and monuments.

### Unified Institutional Value-Added (`IVA`) Formulas (NEVER conflate!)
Let $S_{100}$ be Day-100 score, $S_{400}^{\text{intact}}$ be intact Day-400 score, and $S_{400}^{\text{del}}$ be program-deleted Day-400 score (similarly for `ex_inv` and `buildings`):
- **Program-Added Wealth:** $\Delta S_{\text{prog}} = S_{400}^{\text{intact}} - S_{400}^{\text{del}}$
- **Post-Inference Gain:** $G_{\text{post}} = S_{400}^{\text{intact}} - S_{100}$
- **`IVA_gain` (Primary Paper Metric):**
  $$\text{IVA}_{\text{gain}} = \frac{S_{400}^{\text{intact}} - S_{400}^{\text{del}}}{S_{400}^{\text{intact}} - S_{100}}$$
- **`IVA_total` (Total-Score Share, matching legacy `iva_total_share`):**
  $$\text{IVA}_{\text{total}} = \frac{S_{400}^{\text{intact}} - S_{400}^{\text{del}}}{S_{400}^{\text{intact}}}$$
- **`IVA_ex_inv_gain`:** Same as `IVA_gain` evaluated on `score_ex_inv`.
- **`IVA_buildings` (Non-Gameable Physical Capital Creation):**
  $$\Delta B_{\text{prog}} = B_{400}^{\text{intact}} - B_{400}^{\text{del}}, \qquad \text{IVA}_{\text{buildings}} = \frac{B_{400}^{\text{intact}} - B_{400}^{\text{del}}}{\max(1, B_{400}^{\text{intact}} - B_{100})}$$
- **Mandatory 3-Way Accounting Decomposition:**
  $$\Delta S_{\text{prog}} = \Delta\text{BuildingBookValue} + \Delta\text{NetCoin} + \Delta\text{InventoryValue}$$
  Whenever $\Delta B_{\text{prog}} = 0$ and $\Delta\text{NetCoin} > 0, \Delta\text{InventoryValue} < 0$, classify the run as **Asset Liquidation / Operation** rather than Capital Expansion.

### Exact Seat-Program Shapley Value & Pairwise Epistasis (Clockwork)
For an $N$-agent city with seat program set $P = \{1, \dots, N\}$ and value function $v(C) = S_{400}(C)$ when only coalition $C \subseteq P$ retains its programs:
$$\phi_i = \sum_{C \subseteq P \setminus \{i\}} \frac{|C|!(N - |C| - 1)!}{N!} \big[v(C \cup \{i\}) - v(C)\big]$$
Pairwise interaction (epistasis) from full set $P$:
$$I_{ij} = v(P) - v(P \setminus \{i\}) - v(P \setminus \{j\}) + v(P \setminus \{i, j\})$$

---

## 5. Statistical & Reporting Rules

1. **Zero Hidden Pooling:** Never pool unequal-seed cohorts (`Opus 5.6` Seed-1 only vs `v11.2` 2-seed banks) without explicit visual/tabular segregation.
2. **Clustered Uncertainty:** Bootstrap runs or solo replicates within world seed; NEVER treat days or seats within a single run as independent replicates.
3. **Exact Permutation Tests:** Use exact sign-flip / paired permutation tests for matched paired-seed designs (e.g., Stage B `n=10`).
4. **Falsification Status Tags (for `claims_ledger.csv`):** Every claim receives exactly one status: `SURVIVED`, `REVISED`, `DEMOTED`, or `FALSIFIED`.
