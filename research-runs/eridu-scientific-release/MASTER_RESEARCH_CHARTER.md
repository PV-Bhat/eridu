# OpenERiDU Scientific Release — Synthesized 3-Model Frontier Panel Master Charter

**Date:** 2026-12-23
**Workspace:** `C:\Users\astro\Desktop\Eridu-e11`
**Output Root (Exclusive Write Zone):** `C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\`
**Source Frontier Panel Reports (Read-Only):**
- Panelist 1 (`Claude Opus 5.6 xhigh`): `C:\Users\astro\.gemini\antigravity\brain\bd36ed10-c80a-485e-bc52-fddadd29e649\scratch\panel_opus56_xhigh.md`
- Panelist 2 (`GPT-6.3 Astra xhigh`): `C:\Users\astro\.gemini\antigravity\brain\bd36ed10-c80a-485e-bc52-fddadd29e649\scratch\panel_astra63_xhigh.md`
- Panelist 3 (`Gemini Neon XHigh`): `C:\Users\astro\.gemini\antigravity\brain\bd36ed10-c80a-485e-bc52-fddadd29e649\scratch\panel_neon_xhigh.md`

---

## 1. Hard Safety & Scientific Integrity Rules (Non-Negotiable)

1. **Strict Read-Only Locks:** NEVER modify `eridu/`, `runs/`, `docs/eridu-v11-corpus.json`, or `docs/v11.2/`. All scripts, datasets, audits, verified bibliographies, Kaggle drafts, and publication figures MUST be written under `C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\`.
2. **Zero Paid API Inference Spend:** Every test in this cycle runs strictly offline on the existing `280` run directories (`264–268` complete runs + `40` Stage B BF16 runs) using SQLite queries, `tools/fast_sim/`, `tools/machine_only.py`, `tools/trajectory_genomics.py`, and web/literature verification.
3. **One Canonical Population & Endpoint Dictionary:** The Neon Coordinator MUST freeze `manifest.json` and `endpoint_dictionary.md` BEFORE workers finalize tables or figures so zero contradictory counts or definitions appear anywhere.
4. **Falsification-First Reporting:** Every quantitative claim must state its exact cohort (`v11.2` frozen 148-run vs expanded 264+ frontier corpus vs 40-run Stage B), exact `n`, exact estimator, uncertainty interval, and explicit falsification gate. Never call an `n=1` pilot or observational correlation "causal proof". A killed hypothesis or negative control is a first-class scientific output.
5. **Visual Verification Mandatory:** Every generated figure (PNG + vector PDF/SVG) MUST be visually inspected via `read_file` to confirm zero overlapping text, zero clipped axes, clean typography, raw dots behind summaries, and consistent model color palette.

---

## 2. Three-Model Frontier Panel Convergence (The New Scientific Backbone)

All three independent Extra High panelists (Opus 5.6, GPT-6.3 Astra, Gemini Neon) ran live in-memory audits and counterfactual replays on `runs/`. Their independent discoveries overturn two overstated claims in the Dec 19 paper draft and reveal a **far stronger, NeurIPS/ICLR-caliber scientific story**:

### A. Headline Discoveries to Verify & Elevate
1. **Counterfactual Institutional Persistence & "The Deadline Constant" (3/3 Unanimous Breakthrough):**
   - `opus56-castle-solo-01-a` (`4.02M` D100 -> `99.02M` D400) has **`0.024%` Institutional Value-Added (`+22.5k`)** and `0` Act II buildings because `17/20` policies hard-coded `day < 98/99` stop guards.
   - `opus56-castle-n5-01` (`2.20M` D100 -> `194.86M` D400, `44,628` buildings) owes **`+150.54M` (`78.1%` of post-inference gain; `80.7%` ex-inv)** to saved software—overtaking solo by `2x` (`3.24x` ex-inv), with **Agents 2 & 4 generating `99.92%`** of net expansion!
   - **Critical Mechanism & Protocol Discovery:** `eridu/extend.py` changes `days = 100 -> 400`, which **silently reopens `days_left` guards while keeping `day < 99` shut forever**.
     - Opus 5.6 showed `4/4` accelerating cities go linear under true-horizon replay (`astra-castle-n3-02`: `189x -> 34x, 0 builds`), while neutralizing `day < 99` in `opus56-solo` produces `50,163` buildings in 12 days!
     - Astra 6.3 ran the `2x2` factorial on `opus56-castle-n5-01`: Intact `194.86M`, No extra Guild-Hall actions `45.57M` (`-76.6%`), `days_left = 0` `57.69M` (`-70.4%`), Both `45.36M`, Full deletion `44.32M` -> **`136.96M` additive interaction between expandable action capacity and temporal horizon idiom!**
2. **Horizon Crossover ("Teams Win the Bootstrap, Solo Agents Win the Compounding") & Scale-Invariant Growth Retention:**
   - Opus 5.6 discovered that `S(N=10)` is **above `1.0x` at Day 40** (`Sol: 1.59x -> 0.99x`, `Helium: 1.35x -> 0.80x`, `Hydrogen: 1.11x -> 0.92x`), while `StewardCastle` bot moves opposite (`0.96x -> 1.07x`).
   - Measuring **steady-state growth-rate retention (`r_team / r_solo`, Days 50–100)** collapses exaggerated linear ratios (`Schaeffer et al. 2023`) into a crisp model-family trait (`Opus 5.6: 0.61`, `Opus 5.5: 0.64`, `Astra 6.2: 0.65` vs `Neon: 0.81`, `Sol: 0.84`, `Helium: 0.91`, `Hydrogen: 0.93`, `Astra 6.3 contrib: 0.88`)—demonstrating that `Opus 5.5` (`14k` solo) and `Opus 5.6` (`4.02M` solo, `285x` richer) share almost identical retention!
   - Under-investment in action capacity (**Guild Halls/agent**: Opus 5.6 `4,606` vs `8.8`; Astra 6.2 `1,403` vs `43`) + Astra's ignition lag vs Opus 5.6's Phase-2 compounding drop explain *why* teams lose the late horizon.
3. **Intelligence-as-Labor vs. Intelligence-as-Capital & The Liquidation Mirage (`Helium 26/26`):**
   - `Gemini Helium` stays awake **`98.4%`** of agent-days at `N=10` (vs `Sol 24.9%`), builds **`0` buildings in Act II across `26/26` runs**, and generates `56.8%–70.5%` ex-inventory `IVA` purely by operating/liquidating inventory into coin—sometimes destroying total wealth (`helium-castle-n10-01`: `-104k` total / `-7.4%` vs `+572k` ex-inv).
4. **Stage B (`SmolSwarm-9B` vs `Qwen3.5-9B`): Passive Baseline Failure (`36 / 40` Underperform Doing Nothing!):**
   - Astra 6.3 proved empty replies score `606` (solo) / `2,424` (`N=4`) at Day 100 (`2,412` / `9,648` at Day 400): **`36 / 40` compact model runs underperform issuing empty replies**, even though `SmolSwarm-9B` cuts output tokens `-42.7%` and syntax rejections `-62.2%` (`p = 0.00195`).
   - Astra 6.3 also caught the starting-inventory bug in `X_t = (W_t - W_0) - I_t` (`I_0 = 86 / seat`; adding back `I_0` changes `38/40` negative ex-inv to `8/40`, while the `36/40` passive-baseline failure survives untouched!).
5. **Spontaneous Code-Reuse Wall (`0%` Voluntary Foreign Imports Across All 4 Labs, Now Including Opus 5.6 & Astra 6.3):**
   - Needs exact prompt-verified exposure count + **H9 graft value test** (does grafting each published peer rule into non-importing peers actually raise wealth, or was non-adoption rational?).

### B. Claims to Falsify, Demote, or Correct Immediately
1. **Multi-Layer Hub Disagreement (`Section 5.3`):** BOTH Opus 5.6 and Astra 6.3 proved `88.9%` disagreement is **below** the uniform random null (`93.1%`), only `8/27` sampled days had tie-free hubs, and day-to-day churn is `67–87%`. **Gate:** Test tie-aware permutation nulls + whether pre-Day-100 network centrality **predicts Clockwork's counterfactual seat-program Shapley value**; if it fails to beat activity/chance controls, drop as a headline and preserve the honest negative result!
2. **Corpus & Metric Errata:** Reconcile exact `264–268` complete runs (incl. `GPT-6.3 Astra` `contrib` `10.52M` / `35.0M`), fix `Opus 5.6` solo-record wording, fix `Helium s2 N=10` (`102.16%`, not first super-parity), fix `§3.1` action count (`3 shared + 2 policy-only`), unify `IVA` denominator (`gain_share` vs `total_share`), reconcile `96` vs `99` network days, fix `references.bib` (`MOSAIC` title/authors, `MPT` preprint status), and demote `sol-policyonly-n5-01` (`n=1`) to an explicit pilot.

### C. Google DeepMind × Kaggle $5M Benchmark Fund Alignment (Dec 19, 2026 RFB!)
- Kaggle's **Dec 19, 2026 Request for Benchmarks** explicitly names **multi-agent behavior, swarm coordination, shared-state conflicts, handoffs, manipulation, oversight, and reliability** as one of its 5 highest-priority tracks.
- **Urgent Eligibility Verification:** Sponsorship Track specifies universities & non-profits (check DTU institutional sponsorship vs Partnerships Track!).
- **Key Gaps to Specify in Deliverable Package:** Harbor-format task adapter (`openeridu-task/`), private randomized rule/horizon/skin generator (beyond mere seeds, with `T ~ U[70,130]` randomized horizons and an industrial supply-chain/logistics second skin!), passive + scripted reference controls, tiered short (`60d`, `N=1,3,5`) + full tracks, and concrete budget/compute ask (`$150k` + `500M` generated tokens + Kaggle FDE collaboration).

---

## 3. Swarm Architecture: 1 Neon Coordinator + 5 Gemini Helium (`Medium`) Workers

### Coordinator: **Neon** (`Gemini Neon (Medium)`)
1. **Phase 0 (Freeze Shared Ground Truth):** Inspect the 3 panel reports + `runs/` and write `manifest.json` (canonical inventory of all complete/incomplete/smoke/special runs across the 280 directories) and `endpoint_dictionary.md` (exact mathematical formulas for `S(N)`, `r(N)/r(1)`, `ΔK_t`, `IVA_gain`, `IVA_buildings`, `W` effective work, and passive agency value) inside `research-runs/eridu-scientific-release/`.
2. **Phase 1 (Parallel Execution):** Spawn and manage **5 `Gemini Helium (Medium)` workers** with exclusive subdirectories under `research-runs/eridu-scientific-release/`:
   - **Helium-1 (`ledger`):** Master `264+`-run corpus reconciliation, receipt/effective-work `W` ledger, passive empty-reply control + Stage B `ΔK_t` inventory correction, paper errata ledger, Figure 6 source data + plot.
   - **Helium-2 (`clockwork`):** Full `fast_sim` reproduction of 62 new intact/deleted pairs, 4-condition horizon-semantics counterfactuals (`days=400`, `days_left=0`, rolling `30d`, neutralized `day < 99`) across accelerating + Opus 5.6 + Helium runs, all **`2^5 = 32` Opus N=5 seat coalitions & exact Shapley/epistasis**, 3-way `(ΔBuildings, ΔNetCoin, ΔInventory)` decomposition, `5×5` guild-hall graft vs placebo, external validation of frozen `s7` acceleration predictor (`ROC-AUC 0.979`) on the 65 added runs, Figures 3 & 4.
   - **Helium-3 (`census`):** Horizon-crossover `S(N)` by day (`D1..D100`, raw & token/wake-matched) vs `StewardCastle` bot, hierarchical **growth-rate retention (`r_team / r_solo`, D50–100)** + ignition lag `Δt_GH1`, denominator-split & leave-one-solo-out sensitivity, mechanical constraint controls (AST cap, `ceil(N/3)` orders, guild-hall capacity), `contrib` framing decomposition, Figure 2.
   - **Helium-4 (`switchboard`):** Reconcile `96` vs `99` network days across all `60–69` `N ∈ {10, 20}` runs (including `Helium` `98%`-awake + `Opus 5.6` + `Astra 6.3`), tie-aware permutation nulls, **predictive validity of network centrality against Clockwork's seat Shapley values**, Conway early-talk-to-late-policy test, prompt-verified `0%` reuse exposure count + **H9 published-rule graft value test**, collision catalog, Figure 5 (or collision replacement if centrality fails null!).
   - **Helium-5 (`compass`):** Primary-source verification of every `references.bib` entry (fix `MOSAIC`, verify `MPT`), verified BibTeX additions for all missing classical + 2025–2026 precedents (`SwarmWorld` boundary matrix, `Factorio LE`, `CoffeeBench`, `CooperBench`, `2612.31265`, `Schaeffer 2304.15004`, `2604.02460`, `COMA`, `Difference Rewards`, `AI Economist`, `Melting Pot`, `GovSim`, `MAST`, `Voyager`, `Brooks`, `Conway`, `North`, `Ostrom`, `Woolley 2010`, `Kivelä 2014`, `DeepMind AGI Cognitive Framework 2026`), complete **Kaggle $5M Benchmark Fund Application + Harbor Adapter Spec + Private-World Protocol**, unified publication-grade figure style + Figure 1 schematic + restructured paper outline!
3. **Phase 2 (Cross-Verification & Visual QA Gate):** Have workers cross-check each other's headline numbers (Ledger <-> Census, Clockwork <-> Switchboard, Compass audits all claims), visually inspect all 6 rendered PNG figures (`figures/fig1..fig6.png`) via `read_file` to guarantee publication-grade clarity, and compile the final **`claims_ledger.csv`**, **`RELEASE_SYNTHESIS.md`**, and **`REVISED_ABSTRACT_AND_OUTLINE.md`**.
