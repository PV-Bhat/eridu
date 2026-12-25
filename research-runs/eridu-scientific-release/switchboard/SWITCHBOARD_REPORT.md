# Switchboard Research Report: Multilayer Networks, Spontaneous Code Reuse, and Concurrent Collisions

**Worker:** Switchboard (Helium-4)
**Date:** 2026-12-23
**Write Directory:** `C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\switchboard\`
**Publication Figure:** `figures/fig5.png` (300 DPI) and `figures/fig5.pdf` (vector)
**Canonical Ground Truth:** `manifest.json` (`264` complete 100-day runs; `69` `N in {10, 20}` runs; `171` multi-agent runs `N >= 2`) and `endpoint_dictionary.md`.
**Execution Mode:** Strictly offline, read-only on `runs/` and `eridu/`, zero paid LLM inference calls.

---

## Executive Summary & Falsification Gates

| Hypothesis / Claim | Gate Outcome | Headline Finding |
|---|---|---|
| **H6: Multilayer hub disagreement exceeds chance (`Section 5.3`)** | **FALSIFIED** | Observed `#1 Talk != #1 AutoTrade` is **below** the tie-aware permutation null in every slice (`85.0%` vs `92.7%` `[89.8%, 95.5%]` across all `237` all-4-active run-days in `69` large runs, `p_obs>=null = 1.000`). Both sleeping (`85.5%` vs `93.2%`) and always-awake (`84.9%` vs `90.5%`) cities sit below chance. |
| **Temporal institutionalization (Days 10 to 90)** | **SURVIVED** | Across `69` `N in {10, 20}` runs, active Talk (`>= 3` direct-message edges) collapses from `55%` (Day 10) to `6%` (Day 90), while Policy Web rises from `28%` to `58%` and Automated Trade rises from `17%` to `39%`. |
| **Centrality predicts counterfactual seat influence (`Delta_D400`)** | **FALSIFIED** | Across `4` cities (`opus56-n5-01`, `opus56-n10-01`, `astra-n10-01`, `astra-n10-02`), no centrality layer consistently predicts leave-one-seat-out D400 wealth delta; AutoTrade `rho` flips from `+0.30` and `+0.10` to `-0.81` and `-0.37`. |
| **Conway's Law (early Talk to late Policy/AutoTrade)** | **REVISED** | Weak-to-moderate positive Mantel alignment across `54` cities: early Talk (D1-30) vs late Policy Web (D60-100) cosine `0.3162` vs null `0.2834` (`+0.0327`, `18.5%` runs `p < 0.05`); vs late AutoTrade `0.2836` vs null `0.2432` (`+0.0404`, `14.8%` runs `p < 0.05`). |
| **Spontaneous code-reuse wall (`0%` voluntary foreign imports)** | **SURVIVED** | Across all `171` complete multi-agent runs, `18` true unguided runs published `110` entries exposed in `3,485` prompt-verified accepted wakes with `0` inspections and **`0 / 3,485` (`0.000%`)** voluntary foreign imports. The `2` guided runs (`neon-gen1-n10-s101`: `45`, `neon-gen2-n10-s101`: `25`) logged **`70` foreign imports** across `164` exposed wakes. |
| **H9: Non-adoption of published peer rules was irrational** | **FALSIFIED** | Grafting `26` runnable unguided published policies (`17` runs, `4` model families) blindly into non-importing peers for `D100 -> D400` yields **`0 / 26` (`0.0%`)** positive (`> +1%`), **`10 / 26` (`38.5%`)** neutral (`+/-1%`), and **`16 / 26` (`61.5%`)** negative (`< -1%`) outcomes (median **`-1.69%`**, worst `-42.55%`). |
| **Collision & refusal reconciliation (`opus56-castle-n10-01`)** | **SURVIVED** | Exact reproduction across all `264` complete runs: `opus56-castle-n10-01` logged **`424` manual `action_refused` + `727` policy refusals = `1,151` total refusals**. |

---

## 1. Reconciliation of `96` vs `99` Network Days & Multilayer Audit (H6)

**Source files:** `switchboard/01_multilayer_network_audit.py`, `switchboard/multilayer_network_audit.csv` (`961` rows), `switchboard/hub_null_results.json`, `switchboard/network_cache_69runs.json`.

### 1.1 Exact Cohort & Count Reconciliation
- Canonical `manifest.json` contains **`69`** complete `N in {10, 20}` runs (`52` historical in `viewer-199` + `17` newly added runs including `opus56-castle-n10-01`, `astra63-contrib-n10-01`, `6` Gemini Helium runs, `neon-gen1/2`, `fable-contrib-n20-01`, `hydrogen-contrib`, and `neon-contrib`).
- Re-parsing pure event logs on the **historical `17` flagship runs (Days `5` to `60`, all-4 active `>= 3` edges)** reproduces **`96` run-days (`11` runs)**, matching `scripts/analyze_s7_quarterly_findings.py` exactly. The `99` cited in `OPEN_ERIDU_PAPER_DRAFT.md` reflected `3` extra days from an earlier mixed snapshot/event parse.
- On the historical `52` runs across the `11` sampled days (`10, 15, 20, 25, 30, 35, 40, 50, 60, 75, 90`), all-4 active count is **`26` run-days (`12` runs)** (vs `27` in the earlier snapshot parse).
- Expanding to **all `69` large runs across ALL Days `1` to `100`** yields **`237` all-4-active run-days (`35` runs)**.

### 1.2 Tie-Aware Permutation Nulls (`1,000` Permutations per Slice)

| Slice (All-4 Active, `>= 3` Edges) | `n` Run-Days (`Runs`) | Unique Tie-Free All-4 | Obs `#1 Talk != #1 AutoTrade` | Perm Null Mean `[95% CI]` | `p(obs >= null)` | Daily Median `rho` |
|---|---:|---:|---:|---|---:|---:|
| Historical 52, 11 sample days | `26` (`12`) | `26.9%` | `82.7%` | `93.1%` `[84.6%, 100.0%]` | `0.985` | `+0.040` |
| Expanded 69, 11 sample days | `35` (`17`) | `28.6%` | `85.7%` | `93.2%` `[85.2%, 99.1%]` | `0.972` | `+0.018` |
| **Expanded 69, ALL Days 1 to 100** | **`237` (`35`)** | **`46.4%`** | **`85.0%`** | **`92.7%` `[89.8%, 95.5%]`** | **`1.000`** | **`+0.059`** |
| Sleeping cities (`< 60%` awake) | `194` (`30`) | `42.3%` | `85.5%` | `93.2%` `[90.0%, 96.1%]` | `1.000` | `+0.078` |
| Always-awake (`>= 80%` awake) | `42` (`4`) | `64.3%` | `84.9%` | `90.5%` `[81.8%, 97.6%]` | `0.911` | `+0.028` |

Note: Only `26.9%` (`7/26`) of historical sampled all-4 days and `46.4%` (`110/237`) of full-100-day expanded days even have unique tie-free top hubs across all four layers.

### 1.3 Temporal Churn & Cumulative 100-Day Disattenuated Correlation
- **Next-active-day hub churn** (`d+1..d+3`, across all `69` runs):
  - `Talk`: **`64.7%`** churn (`n = 1,133` transitions; median next-day `rho = +0.546`)
  - `Policy Web`: **`50.8%`** churn (`n = 3,186`; `rho = +0.682`)
  - `Direct Trade`: **`87.7%`** churn (`n = 1,864`; `rho = +0.128`)
  - `Automated Trade`: **`78.1%`** churn (`n = 2,205`; `rho = +0.341`)
- **Cumulative 100-day split-half reliability** (Spearman-Brown corrected, odd vs even days):
  - `Talk = 0.896` (`n = 66`), `Policy Web = 0.974` (`n = 61`), `Direct Trade = 0.669` (`n = 65`), `Automated Trade = 0.857` (`n = 63`).
- **Cumulative 100-day interlayer correlations (raw vs disattenuated median `rho`):**
  - `Talk` vs `Automated Trade`: `+0.192` raw, **`+0.213`** disattenuated (`n = 62`)
  - `Talk` vs `Policy Web`: `+0.197` raw, **`+0.221`** disattenuated (`n = 60`)
  - `Talk` vs `Direct Trade`: `+0.368` raw, **`+0.645`** disattenuated (`n = 65`)
  - `Direct Trade` vs `Automated Trade`: `+0.363` raw, **`+0.584`** disattenuated (`n = 63`)
  - `Policy Web` vs `Automated Trade`: `+0.677` raw, **`+0.744`** disattenuated (`n = 61`)

Averaging across the full 100 days removes daily measurement noise and shows that communication and operational layers are **moderately positively correlated**, not orthogonal.

---

## 2. Pre-Day-100 Centrality vs. Counterfactual Influence & Conway's Law

**Source files:** `switchboard/04_centrality_vs_shapley.py`, `switchboard/centrality_vs_shapley.csv` (`35` seat rows), `switchboard/centrality_and_conway_summary.json`.

Using `FastEngine` (Zero-Policy wipe of one seat at Day 100, run to Day 400 under `shipped_d400`), Spearman rank correlations between pre-Day-100 centrality/wealth baselines and leave-one-seat-out `Delta_D400` are:

| Run (`D400` Intact) | `Talk` `rho` | `Policy Web` `rho` | `Direct Trade` `rho` | `AutoTrade` `rho` | `D100 Wealth` `rho` | `D100 Bldgs` `rho` | Structural Note |
|---|---:|---:|---:|---:|---:|---:|---|
| `opus56-castle-n5-01` (`194.86M`) | `+0.300` | `+0.600` | `0.000` | `+0.300` | `+0.300` | `+0.300` | Conjunctive ring: deleting **any single seat** collapses D400 to `~44.4M` (`-77.16%` to `-77.21%` each). |
| `opus56-castle-n10-01` (`16.67M`) | `+0.184` | `+0.309` | `-0.636` | `-0.806` | `-0.224` | `+0.018` | `Agent-9` is value-destroying (`-2.23M` / `-13.38%`) despite having the 2nd highest `AT` volume (`4,188`). |
| `astra-castle-n10-01` (`27.70M`) | `+0.626` | `-0.103` | `+0.055` | `+0.103` | `-0.249` | `+0.188` | `Agent-10` alone drives `+19.45M` (`70.20%`); `Agent-6` is `-3.62M` (`-13.07%`). |
| `astra-castle-n10-02` (`142.40M`) | `-0.299` | `-0.285` | `+0.794` | `-0.370` | `-0.079` | `-0.055` | Distributed (`32.5%` to `55.6%` each); lowest-wealth seat `Agent-9` (`61k`) drives `+79.22M` (`55.63%`). |

**Conway's Law Mantel Test (`n = 54` large runs, `500` node-label permutations per run):**
- Early `Talk` (Days `1` to `30`) vs late `Policy Web` (Days `60` to `100`): mean cosine **`0.3162`** vs permutation null **`0.2834`** (`+0.0327`, **`18.5%`** of runs individually `p < 0.05` vs `5%` expected).
- Early `Talk` (Days `1` to `30`) vs late `Automated Trade` (Days `60` to `100`): mean cosine **`0.2836`** vs permutation null **`0.2432`** (`+0.0404`, **`14.8%`** of runs individually `p < 0.05`).

---

## 3. Spontaneous Code-Reuse Wall & H9 Graft Value Test

**Source files:** `switchboard/02_reuse_exposure_audit.py`, `switchboard/reuse_exposure_audit.csv` (`20` runs with library activity), `switchboard/published_rules_catalog.json` (`80` entries), `switchboard/05_h9_graft_value.py`, `switchboard/h9_graft_value.csv` (`26` tested grafts).

### 3.1 Exact Prompt-Verified Exposure Reconciliation (All `171` Multi-Agent Runs)
- **True unguided runs with published library entries:** **`18` runs** (including newly added **`astra63-contrib-n10-01`**: `19` published / `740` exposed wakes, and **`opus56-castle-n10-01`**: `2` published / `241` exposed wakes; also `hydrogen-contrib-n5/10/20`, `neon-castle-01/02/04/n10-02`, and `neon-contrib-n3/5/10/20`).
  - Published entries: **`110`**
  - Prompt-verified exposed accepted wakes: **`3,485`** (reconciled up from `3,244` in the earlier draft)
  - `library_inspected` events: **`0`**
  - Voluntary foreign `library_imported` events: **`0 / 3,485` (`0.000%`)**
- **Guided library-reuse pair (`2` runs):**
  - `neon-gen1-n10-s101`: `8` published, `84` exposed wakes, **`45` foreign imports** (Flag for Ledger/Coordinator: `manifest.json` currently lists `framing: "standard"` for `neon-gen1-n10-s101`, yet it contains `45` guided imports!).
  - `neon-gen2-n10-s101`: `9` published, `80` exposed wakes, **`25` foreign imports**.
  - Combined guided total: **`70` foreign imports** across `164` exposed wakes (`42.7%` imports per exposed wake), matching the exact `70 / 70` cited in `OPEN_ERIDU_PAPER_DRAFT.md`.

### 3.2 H9 Falsification Gate: Counterfactual Graft Value (`n = 26` Unguided Rules, `17` Runs)
Each published policy still present in its author's Day-100 machine was appended (with valid `p<N>` ID and `on=True`) to all non-importing peer seats and evaluated via `FastEngine` from Day 100 to Day 400:
- **Positive (`> +1%`):** **`0 / 26` (`0.0%`)**
- **Neutral (`-1%` to `+1%`):** **`10 / 26` (`38.5%`)** — only `2` rules had any positive gain (`neon-contrib-n10-02` `Agent-1/p21` and `p22`, both `+21,712` / `+0.64%`).
- **Negative (`< -1%`):** **`16 / 26` (`61.5%`)** — median **`-1.69%`**. Largest losses:
  - `neon-contrib-n3-01` `Agent-1/p16`: `-519,275` (**`-42.55%`**)
  - `neon-castle-01` `Agent-1/p13`: `-319,109` (**`-28.81%`**)
  - `hydrogen-contrib-n5-01` `Agent-3/p2` and `p23`: `-187,859` (**`-23.57%`**)
  - `hydrogen-contrib-n20-01` `Agent-20/p23`: `-130,917` (**`-5.08%`**)
  - `opus56-castle-n10-01` `Agent-9/p31`: `-714,315` (**`-4.29%`**)
  - `astra63-contrib-n10-01` `Agent-1/p68` and `p91`: `-18,006,711` (**`-1.78%`**)

**Interpretation:** Blindly importing unadapted peer policies degrades city wealth in `61.5%` of cases and never achieves `> +1%` gain. This reframes the `0%` spontaneous import rate: under naive copy-without-adaptation, non-adoption is **economically rational** rather than purely irrational laziness.

---

## 4. Concurrent Collision & Refusal Catalog (`264 / 264` Complete Runs)

**Source files:** `switchboard/03_collision_catalog.py`, `switchboard/collision_catalog.csv` (`264` rows).

- **Exact reconciliation:** `opus56-castle-n10-01` logged **`424` manual `action_refused` + `727` policy `policy_fired` refusals = `1,151` total refusals** (exact match).
- **Large-city (`N in {10, 20}`) refusal rates by model family:**

| Model Family | Runs | Manual Refused / Total | Manual Rate | Policy Refused / Total | Policy Rate |
|---|---:|---:|---:|---:|---:|
| GPT-6.3 Astra | `1` | `1,066 / 3,999` | `26.7%` | `25 / 27,881` | **`0.1%`** |
| GPT-6.2 Sol | `4` | `609 / 4,424` | `13.8%` | `92 / 56,868` | **`0.2%`** |
| GPT-6.2 Astra | `4` | `3,594 / 10,412` | `34.5%` | `1,234 / 113,697` | **`1.1%`** |
| Gemini 4 Neon | `10` | `5,474 / 13,995` | `39.1%` | `2,881 / 104,949` | **`2.7%`** |
| Claude Opus 5.6 | `1` | `424 / 1,631` | `26.0%` | `727 / 10,229` | **`7.1%`** |
| Inkling 2 Small | `2` | `201 / 975` | `20.6%` | `377 / 2,634` | `14.3%` |
| Claude Fable 5.2 | `5` | `2,546 / 7,794` | `32.7%` | `3,578 / 20,657` | `17.3%` |
| GPT-6.1 Terra | `4` | `2,597 / 6,661` | `39.0%` | `3,078 / 15,979` | `19.3%` |
| Gemini Helium | `6` | `15,761 / 31,041` | **`50.8%`** | `4,346 / 18,892` | `23.0%` |
| Claude Opus 5.5 | `12` | `1,914 / 7,721` | `24.8%` | `10,257 / 37,218` | `27.6%` |
| Inkling 2 Mini | `4` | `199 / 819` | `24.3%` | `1,342 / 4,685` | `28.6%` |
| Gemini 4 Hydrogen | `16` | `10,520 / 29,697` | `35.4%` | `28,003 / 91,846` | `30.5%` |

Policy refusal rate cleanly tracks institutional execution quality (`0.1%` to `1.1%` for Astra/Sol vs `23.0%` to `30.5%` for Helium/Opus 5.5/Inkling/Hydrogen). Helium's `50.8%` manual refusal rate reflects heavy concurrent contention from staying awake nearly continuously.

---

## 5. Artifacts Generated

All files written strictly inside `switchboard/` and `figures/`:
- `switchboard/multilayer_network_audit.csv` (`961` rows)
- `switchboard/hub_null_results.json`
- `switchboard/network_cache_69runs.json` (`2.51 MB`)
- `switchboard/centrality_vs_shapley.csv` (`35` rows)
- `switchboard/centrality_and_conway_summary.json`
- `switchboard/reuse_exposure_audit.csv` (`20` runs)
- `switchboard/published_rules_catalog.json` (`80` entries)
- `switchboard/h9_graft_value.csv` (`26` tested rules)
- `switchboard/collision_catalog.csv` (`264` runs)
- `switchboard/SWITCHBOARD_REPORT.md`
- `figures/fig5.png` (300 DPI, visually inspected via `read_file`) and `figures/fig5.pdf`
