# Clockwork Report: Counterfactual Persistence, The Deadline Constant, Exact Shapley Credit, and External Validation

**Worker:** Clockwork (Gemini Helium-2)  
**Scope:** Strictly offline deterministic counterfactuals via `tools/fast_sim/` and read-only SQLite (`mode=ro`). Zero paid LLM calls. Zero edits to `eridu/`, `runs/`, `docs/eridu-v11-corpus.json`, or `docs/v11.2/`.  
**Canonical Ground Truth:** `manifest.json` (`264` complete 100-day runs) and `endpoint_dictionary.md`.

---

## Executive Summary & Falsification Gates

| Gate / Claim | Test Cohort & `n` | Headline Result | Status |
| :--- | :--- | :--- | :--- |
| **Exact Act II Replay** | 31 new runs (`62` branches: 26 Helium + 5 Opus 5.6) + 12 historical accelerating + 10 controls (`52` total pairs) | **31/31 intact** and **31/31 deleted** bit-exact integer match against `act2_exact_d400.json`; **52/52** exact accounting identity `dS = dB + dC + dI` (`3` massive pairs timed out past 172k-222k buildings and are flagged) | **SURVIVED** |
| **H3 (Horizon Persistence)** | 12 historical accelerating cities under `true_horizon` (`days_left = 0`) | **0 / 12** still accelerate (`accel_ratio >= 1.3`); maximum `accel_ratio` drops to `1.2521` (`astra-castle-n3-01`), with 10/12 collapsing to ~`1.00` linear | **FALSIFIED** |
| **H4 (Horizon Sensitivity)** | 32 runs (`128` branches) across `shipped_d400`, `true_horizon`, `rolling_30d`, `guard_neutralized` | **12 / 12** historical accelerating cities (and **17 / 32** runs total) shift Day-400 score by `> 10%` when switching `shipped_d400` to `true_horizon` (`-23.9%` to `-97.2%`; `neon-solo-01-b` reverses `+1,065.2%`) | **SURVIVED** |
| **H5 (Guild-Hall Graft)** | `5 x 5` causal matrix (`5` stagnant N=5 targets x `5` treatments, prepended to `policy_order`, genuine `opus56/p61` E-10 AST) | Placebo exact zero drift (`5/5`). `guild_hall_build_only`: **0 / 5** reach `>= 1.10x` (`0.53x` to `1.00x`). `dynamic_expand_loop`: **2 / 5** reach `>= 1.10x` (`opus-castle-01` `1.39x`, `neon-castle-01` `1.24x`; `hydrogen-castle-01` `0.55x`). Guild halls are a necessary multiplier, not a standalone sufficient graft. | **FALSIFIED** |
| **Frozen `s7` Core-5 Predictor** | External validation on 65 newly added runs (`33` labeled: `2` accel, `31` non-accel), zero retuning | Shrinks from `0.9790` LOMO to **0.8548** external ROC-AUC (`AP = 0.2429`; at `p >= 0.5`: `TP=0, FP=2, TN=29, FN=2`, `93.5%` specificity, `0.0%` recall). Single physical feature `guild_hall_staffed_per_agent` achieves **0.9194** ROC-AUC (`AP = 0.3667`). | **REVISED** |

---

## 1. Exact Act II Replay & 3-Way Accounting Decomposition (`act2_3way_decomposition.csv`)

Every Day-100 state was loaded read-only from `runs/<run_id>/run.sqlite`, extended via canonical `eridu/extend.py` to Day 400, and decomposed exactly as:

$$\Delta S_{\text{prog}} = \Delta\text{BuildingBookValue} + \Delta\text{NetCoin} + \Delta\text{InventoryValue}$$

Verification checks (`act2_3way_summary.json`):
- **31/31** exact integer match on `intact` and **31/31** on `program_deleted` vs `runs/<run_id>/act2_exact_d400.json`.
- **52/52** exact accounting identity (`delta_building_bv + delta_net_coin + delta_inv_val == delta_s_prog`).
- **3 censored timeouts** (stopped before Day 400 because city size exploded past 172k-222k buildings; excluded from Day-400 endpoint claims): `astra-castle-n3-02`, `astra-castle-n20-02`, and `astra63-contrib-n10-01`.

Selected contrasting outcomes:
- **True Capital Compounding:**
  - `opus56-castle-n5-01`: `dS = +150,542,286` (`dB = +4,274,911`, `dC = +16,434,091`, `dI = +129,833,284`, `+36,723` new buildings, `IVA_gain = 78.1%`).
  - `astra-castle-n10-02`: `dS = +86,655,809` (`dB = +15,653,165`, `dC = +8,684,407`, `dI = +62,318,237`, `+65,244` new buildings).
  - `opus56-castle-n3-01`: `dS = +16,172,199` (`dB = +732,205`, `dC = +1,827,810`, `dI = +13,612,184`, `+3,280` new buildings).
  - `sol-solo-01-b`: `dS = +10,212,534` (`dB = +328,141`, `dC = +1,127,086`, `dI = +8,757,307`, `+3,104` new buildings).
- **Horizon-Terminated (Zero New Act II Buildings):**
  - `opus56-castle-solo-01-a`: `dS = +22,479` (`dB = 0`, `dC = +53,925`, `dI = -31,446`, `0` new buildings, `IVA_gain = 0.024%`).
  - `astra63-contrib-solo-01-a`: `dS = +19,770` (`dB = 0`, `dC = +45,810`, `dI = -26,040`, `0` new buildings).
- **Zero-New-Build Liquidation / Upgrade Mirage & Value Destruction:**
  - `helium-castle-n10-01`: `dS = -104,071` (`dB = +348,096` from castle/monument/upgrade book value, `dC = +224,228`, `dI = -676,395`, **`0` new buildings**).
  - `opus56-castle-n10-01`: `dS = -336,551` (`dB = +1,851,004`, `dC = +192,663`, `dI = -2,380,218`, `+927` new buildings).
  - `neon-solo-01-b`: `dS = -2,678,372` (`dB = +11,307`, `dC = -337,240`, `dI = -2,352,439`, `+67` new buildings).

---

## 2. The Deadline Constant: AST Scan & 4-Condition Horizon Counterfactuals

### 2.1 Corpus-Wide Day-Guard Catalog (`day_guard_catalog.csv`, `n = 264` complete runs)
Across **`28,072`** Day-100 saved policies:
- `1,448` policies reference `day` only, `2,675` reference `days_left` only, `98` reference both, and **`545`** contain static `day < 90..101` cutoffs.
- `124 / 264` runs reference `day`, `115 / 264` reference `days_left`, and `51 / 264` contain static `day` cutoffs in `[90, 101]`.
- `Gemini Helium` (`26` runs, `2,370` policies) contains **0** static `day` cutoffs and only `1` build policy referencing `days_left`, explaining its complete immunity (`0.0%` shift across all 4 horizon modes).

### 2.2 Four-Condition Counterfactual (`horizon_counterfactuals.csv`, `32` runs / `128` branches)
Comparing `shipped_d400` (`days = 400`) vs `true_horizon` (`days_left = 0`), `rolling_30d` (`days_left = 30`), and `guard_neutralized` (`day < 95..101 -> true`):
- **H3 (`FALSIFIED`):** `0 / 12` historical accelerating cities maintain `accel_ratio >= 1.3` under `true_horizon` (using `(D400 - D250) / (D250 - D100)`; note that under `shipped_d400`, `6 / 12` exceed `1.3` on that symmetric 150-day split).
- **H4 (`SURVIVED`):** `12 / 12` historical accelerating cities (`17 / 32` total runs) change Day-400 score by `> 10%` under `true_horizon`:
  - `astra-contrib-n2-01`: `53.74x -> 1.53x` (`-97.2%`)
  - `astra-castle-n3-01`: `35.61x -> 4.02x` (`-88.7%`)
  - `sol-solo-01-b`: `116.48x -> 17.05x` (`-85.4%`)
  - `astra-castle-n10-01`: `26.61x -> 7.70x` (`-71.1%`)
  - `opus56-castle-n5-01`: `88.67x -> 26.25x` (`-70.4%`)
  - `neon-solo-01-b`: `1.78x -> 20.76x` (`+1,065.2%` reversal prevented by `days_left = 0`)
- **Latent Capacity Unlock (`guard_neutralized`):** Removing static `day < 98/99` stop guards on `opus56-castle-solo-01-a` jumps it from `24.65x` (`0` new buildings) to **`36.24x` (`+94,015` new buildings before timeout)**.

---

## 3. Exact `2^5 = 32` Opus N=5 Shapley Values, 2x2 Factorial & N=10 LOO

All partial coalitions rebuilt `machine_plan` cleanly via `eridu.machine.graph(...)` so cross-seat signal deletions never crash evaluation (`opus56_n5_coalitions_32.csv`, `opus56_n5_shapley.csv`, `opus56_n5_factorial.json`).

### 3.1 Exact Shapley Values (`opus56-castle-n5-01`)
Efficiency check: `sum(phi) = 150,542,285.99 == v(P) - v(empty) = 150,542,286`.
- **`Agent-4`:** `phi = +99,164,840.6` (**`65.87%`**, `LOO = +100,870,477`)
- **`Agent-2`:** `phi = +49,284,953.9` (**`32.74%`**, `LOO = +53,938,104`)
- `Agent-3`: `phi = +2,013,942.6` (`1.34%`, `LOO = +3,757,305`)
- `Agent-5`: `phi = +406,586.0` (`0.27%`, `LOO = +276,966`)
- `Agent-1`: `phi = -328,037.2` (`-0.22%`, `LOO = +3,539,413`)

**Agents 2 and 4 account for `98.61%` of exact Shapley credit** because `Agent-1`'s `grow_guild` rule freezes at `day < 90` while `Agent-2` (`bulk_slots`, `days_left >= 4`) and `Agent-4` (`halls`, `days_left > 8`) reopen under `eridu/extend.py`.

### 3.2 Exact `2 x 2` Guild-Hall x Horizon Factorial (`opus56-castle-n5-01`)
- `Intact` (`GH + shipped_d400`): **`194,862,849`**
- `days_left = 0` (`true_horizon`): **`57,693,580`** (`-70.4%`)
- `No extra guild-hall actions`: **`45,567,746`** (`-76.6%`)
- `Both (no GH + dl = 0)`: **`45,360,795`**
- `Full program deletion`: **`44,320,563`**
- **Super-Additive Interaction `I(GH x Horizon)`:** **`+136,962,318`**

### 3.3 Seat-Level Causal Influence Export for Switchboard (`seat_causal_influence.csv`)
Contains `35` seat rows (`run_id, seat, delta_total, delta_ex_inv, delta_buildings, shapley_total`) covering `opus56-castle-n5-01` (exact Shapley + LOO), `opus56-castle-n10-01` (LOO), `astra-castle-n10-01` (LOO), and `astra-castle-n10-02` (LOO).

---

## 4. Causal `5 x 5` Guild-Hall Rule Transplant Matrix (`transplant_matrix.csv`)

Targets (`N=5`, Seed 1): `helium-castle-n5-01`, `hydrogen-castle-01`, `neon-castle-01`, `opus-castle-01`, `sol-castle-01`.  
All injected rules use genuine E-10 AST syntax (`can_afford` 1-arg for L1, `count_ge`), policy IDs `p991..p994` (required by `machine_fast.py:1291`), rebuilt `machine_plan`, and prepended execution priority (`policy_order[0]`).

- **Placebo (`p991`, `when: false`):** Exact `0` drift on `5/5` targets.
- **`guild_hall_build_only` (`p992`):** Built `+8` to `+198` buildings, yet **`0 / 5`** targets beat `1.10x` (`helium: 0.85x`, `hydrogen: 0.53x`, `neon: 1.00x`, `opus55: 0.97x`, `sol: 0.81x`).
- **`guild_hall_plus_house` (`p993`):** **`1 / 5`** beats `1.10x` (`opus55: 1.39x`, `neon: 1.03x`, others `0.76x` to `0.86x`).
- **`dynamic_expand_loop` (`p994`):** Built `+29` to `+7,991` buildings, yet only **`2 / 5`** beat `1.10x` (`opus55: 1.39x`, `neon: 1.24x`; `helium: 0.96x`, `sol: 0.84x`, `hydrogen: 0.55x`) due to crowding out host city trader/order policies at `policy_order[0]`.
- **Gate H5:** **`FALSIFIED`**.

---

## 5. External Validation of Frozen `s7` Core-5 Predictor (`predictor_external_val.json`)

Trained strictly on the original `179` Act II continuations (`12` positive) using `policy_ablation_audit.py`'s exact `fit_l2_logistic(..., l2=10.0, balanced=True)` with zero retuning, then evaluated on all `65` newly added complete 100-day runs (`33` labeled with exact Day-400 trajectories: `2` accelerating [`opus56-castle-n3-01` `ar=1.525`, `opus56-castle-n5-01` `ar=1.662`], `31` non-accelerating):
- **Core-5 External ROC-AUC:** **`0.8548`** (vs `0.9790` LOMO), **AP = `0.2429`**.
- **At `p >= 0.5`:** `TP = 0`, `FP = 2`, `TN = 29`, `FN = 2` (Sensitivity `0.0%`, Specificity `93.5%`, PPV `0.0%`). Both Opus 5.6 accelerating cities had `param_dynamic_build_flag = 0.0` in the `s7` AST parser despite accelerating via `days_left` loops.
- **Guild-Hall Staffing Baseline (`guild_hall_staffed_per_agent`):** **`0.9194`** external ROC-AUC (`AP = 0.3667`), outperforming the 5-feature predictor on the new cohort.
- **Gate Status:** **`REVISED`**.

---

## 6. Generated Artifacts & Publication Figures

- Data & tables in `research-runs/eridu-scientific-release/clockwork/`:
  - `act2_3way_decomposition.csv`, `act2_3way_summary.json`
  - `day_guard_catalog.csv`
  - `horizon_counterfactuals.csv`, `horizon_gates_summary.json`
  - `opus56_n5_coalitions_32.csv`, `opus56_n5_shapley.csv`, `opus56_n5_factorial.json`
  - `seat_causal_influence.csv` (for **Switchboard**)
  - `transplant_matrix.csv`, `transplant_summary.json`
  - `predictor_external_val.json`, `predictor_external_val_runs.csv`
  - `guild_hall_trajectories_d1_100.csv`
- Publication figures (300 DPI PNG + vector PDF, visually inspected via `read_file`):
  - `figures/fig3.png` + `figures/fig3.pdf`
  - `figures/fig4.png` + `figures/fig4.pdf`
