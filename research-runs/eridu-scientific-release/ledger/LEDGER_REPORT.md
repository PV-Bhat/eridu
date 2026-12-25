# Ledger Audit Report (Helium-1)

**Date:** 2026-12-23  
**Exclusive Write Zone:** `C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\ledger\`  
**Figure Output:** `figures/fig6.png` (300 DPI) and `figures/fig6.pdf` (vector PDF)  
**Zero Paid LLM Inference:** Strictly offline read-only audit against `eridu/`, `runs/`, `manifest.json`, and `endpoint_dictionary.md`.

---

## 1. Master 264-Run Corpus Reconciliation (`master_corpus_264.csv`)

- **Reconciled count:** `264 / 264` complete 100-day runs (`0` score mismatches across `manifest.json`, SQLite `head.state`, `export/observer/run_manifest.json`, and `export/observer/aggregates/daily_summary.json`).
- **Cryptographic `system_sha256` framing census (resolves the 3rd special run):**
  - `167` standard (`be9320bc8f974d92...`)
  - `94` contrib (`9478e0954baa32a2...`)
  - `3` special prompt hashes:
    1. `neon-gen1-n10-s101` (`d4a56c3d87482fe0...`)
    2. `neon-gen2-n10-s101` (`348852d861e835a1...`)
    3. `sol-policyonly-n5-01` (`a6c237ce973bc099...`)
  - Total: `167 + 94 + 3 = 264`.
- **Action-slot switch verification:** `264 / 264` complete castle runs use `shared_actions = 3` and `policy_actions = 2` (5 total slots, whereas `eridu/rules.py` default `ACTIONS_PER_DAY = 4`).
- **Committed wakes vs raw accepted attempts:** `54 / 264` runs have `accepted_attempts > committed_wakes` due to aborted tries or retries. For `opus56-castle-solo-01-a`, `attempts = 42` (`aborted = 1`) while actual `wake_resolved` events = `41`.
- **Refusal-channel separation (Opus 5.5 N=10):** Manual `action_refused` and automated `policy_fired` (`data.outcome == "refused"`) are separate event streams:
  - Standard `opus-castle-n10-01`: `action_refused = 50`, `policy_fired refused = 532` (total `582`).
  - Standard `opus-castle-n10-02`: `action_refused = 38`, `policy_fired refused = 363` (total `401`).
  - Combined standard N=10: `88` manual + `895` policy = `983` total refusals.
  - Contrib `opus-contrib-n10-01..04`: `486` manual + `1,855` policy = `2,341` total refusals.

---

## 2. Effective Generated Work (`W_eff`) & Resource Ledger (`resource_ledger.csv`)

Separated `input_uncached`, `input_cached`, `cache_creation_tokens`, `output_tokens`, and `reasoning_tokens` from `attempts.receipt` JSON across all `264` runs. For `agy` backend runs where thinking-token inclusion is ambiguous, reported inclusive (`W_eff_low = max(out, thinking)`) and additive (`W_eff_high = out + thinking`) bounds.

Key `N=10` wake-utilization contrast:
- **Gemini Helium standard (`helium-castle-n10-01/02`):** `990 + 978 = 1,968 / 2,000` = **`98.4%`** awake (all 4 Helium N=10 incl. contrib: mean `99.1%`, median `99.3%`, median `Score/Wake = 228.6`).
- **GPT-6.2 Sol standard (`sol-castle-n10-01/02`):** `247 + 251 = 498 / 2,000` = **`24.9%`** awake (median `Score/Wake = 3,149.4`).
- **Claude Opus 5.6 (`n=1`):** `42.0%` awake (`Score/Wake = 3,445.5`).
- **GPT-6.3 Astra contrib (`n=1`):** `100.0%` awake (`Score/Wake = 35,002.3`).
- **GPT-6.2 Astra standard (`n=2`):** `48.1%` awake (median `Score/Wake = 3,990.5`).
- **Gemini 4 Neon (`n=6`):** median `22.4%` awake (median `Score/Wake = 1,544.4`).
- **Gemini 4 Hydrogen (`n=8`):** median `40.2%` awake (median `Score/Wake = 384.2`).
- **Claude Opus 5.5 (`n=6`):** median `25.2%` awake (median `Score/Wake = 96.2`).

---

## 3. Stage B (`SmolSwarm-9B` vs `Qwen3.5-9B`, `n=40`) Passive-Baseline & `Delta K_t` Audit (`stage_b_audit.csv`, `stage_b_summary.json`)

- **Starting inventory verified in `eridu/rules.py`:** `I_0 = 86` per seat (`10 bread*3 + 20 timber*1 + 12 bricks*3`).
- **Deterministic passive empty-reply baseline (identical across all 10 seeds `311..320`, using exact Act I `days=100` + `extend days=400` semantics):**
  - `N=1`: D100 = **`606`** (`X_100 = -86`, `DeltaK_100 = 0`), D400 = **`2,412`** (`X_400 = -86`, `DeltaK_400 = 0`).
  - `N=4`: D100 = **`2,424`** (`X_100 = -344`, `DeltaK_100 = 0`), D400 = **`9,648`** (`X_400 = -344`, `DeltaK_400 = 0`).
  - *Protocol note:* Running a single uninterrupted `days=400` game skips final-day consumption only once (Day 400), yielding `600/2,400` at Day 100 and `2,406/9,624` at Day 400; `extend` from a closed Day-100 snapshot skips consumption on both Day 100 and Day 400 (`+6/seat`), matching `606/2,424` and `2,412/9,648`.
- **Passive-baseline failure (`SURVIVED`):** **`36 / 40`** runs underperform doing nothing at Day 100 (`qwen N=1: 10/10`, `qwen N=4: 9/10`, `smol N=1: 8/10`, `smol N=4: 9/10`); **`35 / 40`** underperform passive at Day 400 intact.
- **Starting-inventory correction (`X_t` bug `FALSIFIED`):**
  - Legacy `X_100 = (W_100 - W_0) - I_100`: **`38 / 40`** negative (`qwen N=1: 10/10`, `qwen N=4: 9/10`, `smol N=1: 9/10`, `smol N=4: 10/10`).
  - Corrected `Delta K_100 = X_100 + 86 * N`: **`8 / 40`** negative (`qwen N=1: 6/10`, `qwen N=4: 0/10`, `smol N=1: 1/10`, `smol N=4: 1/10`).
  - Legacy `N=4 E_ex_inv_per_1k_out` contrast: `-0.905 [-1.502, -0.308], p = 0.01172` (`2/10` Smol wins; spurious artifact of dividing negative `X_100` by fewer tokens).
  - Corrected `N=4 E_delta_k_per_1k_out` contrast: **`+0.225 [-0.411, +0.861], p = 0.43945` (`6/10` Smol wins; null)**.
- **Exact `N=4` paired sign-flip contrasts (`2^10 = 1,024` sign flips, `SmolSwarm-9B` vs `Qwen3.5-9B`):**
  - Output tokens: `-97,369 [-112,313, -82,425]`, geom ratio **`0.573x [0.523, 0.629]`**, `p = 0.00195` (`lower 10/10`).
  - E-10 edit rejections: `-161.8 [-182.7, -140.9]`, geom ratio **`0.378x [0.330, 0.434]`**, `p = 0.00195` (`fewer 10/10`).
  - `Score / 1k Output Tokens`: `+5.506 [+3.649, +7.363]`, geom ratio **`1.686x [1.505, 1.890]`**, `p = 0.00195` (`10/10` Smol wins).
  - Day-100 Total Score / Agency Value: `-72.2 [-221.0, +76.6]`, geom ratio `0.967x [0.877, 1.066]`, `p = 0.27539` (`4/10` Smol wins).

---

## 4. Inventory-Valuation Sensitivity (`H7`, `inventory_sensitivity.csv`)

Re-scored all `264` Day-100 runs and `31` recoverable Day-400 intact runs (`act2_exact_d400.json`, spanning only 2 models: `Claude Opus 5.6` and `Gemini Helium`) at `alpha in {0%, 25%, 50%, 75%, 100%}`:
- **`D100_all_264` (`12` models):** Model-median Spearman rho vs `alpha = 100%` is **`0.9790`** (`alpha = 0%`), `0.9930` (`25%`), `1.0000` (`50%`, `75%`). Run-level Spearman rho ranges from `0.9926` (`0%`) to `0.9996` (`75%`).
- **`D100_standard_only` (`168` runs, `11` models):** Model-median Spearman rho = **`0.9909`** across all `alpha in {0%, 25%, 50%, 75%}`; only 1 swap (`#5 Gemini Helium <-> #6 Gemini 4 Hydrogen` at `alpha = 0%`).
- **Notable tail:** `Inkling 2 Mini` median inventory share is `102.84%` (negative median ex-inventory wealth).

---

## 5. Errata Ledger (`errata_ledger.csv`)

Documented `14` verified errata (`E-01` through `E-14`) covering `OPEN_ERIDU_PAPER_DRAFT.md`, `OPEN_ERIDU_Q4_2026_REPORT.md`, and internal framing notes (`2` `CRITICAL`, `4` `HIGH`, `6` `MEDIUM`, `2` `LOW`). Key falsified/demoted items: `E-03` (`X_t` bug -> `FALSIFIED`), `E-05` (`sol-policyonly-n5-01` `n=1` pilot -> `DEMOTED`), `E-08` (Helium s2 N=10 "first super-parity" -> `DEMOTED`), `E-10` (Q4 `n=96` vs Paper `n=99` network days and random null `93.1%` -> `DEMOTED`).

---

## 6. Deliverables Created

- `ledger/master_corpus_264.csv`
- `ledger/resource_ledger.csv`
- `ledger/stage_b_audit.csv`
- `ledger/stage_b_summary.json`
- `ledger/inventory_sensitivity.csv`
- `ledger/inventory_sensitivity_summary.json`
- `ledger/errata_ledger.csv`
- `ledger/LEDGER_REPORT.md`
- `figures/fig6.png` & `figures/fig6.pdf` (visually verified via `read_file`: zero clipping, zero overlap)
- Reproducible scripts: `ledger/audit_stage_b.py`, `ledger/audit_corpus_264.py`, `ledger/audit_inventory_sensitivity.py`, `ledger/check_refusals_and_wakes.py`, `ledger/build_errata_ledger.py`, `ledger/plot_fig6.py`
