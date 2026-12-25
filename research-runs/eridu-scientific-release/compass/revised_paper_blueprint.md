# Restructured Paper Blueprint (NeurIPS / ICLR Datasets & Benchmarks Track)

**Author:** Compass (Helium-5)  
**Date:** 2026-12-23  
**Base Draft Audited:** `docs/paper/OPEN_ERIDU_PAPER_DRAFT.md`  
**Canonical Ground Truth:** `manifest.json` (`264` complete 100d frontier runs + `40` Stage B compact-model runs) & `endpoint_dictionary.md` (Frozen v1.0)

---

## 1. Title & Abstract Candidates

### Candidate Titles
1. **Recommended (Balanced, Benchmarks & Mechanisms):**  
   *OpenERiDU: Measuring Multi-Agent Scaling and Zero-Inference Institutional Afterlife in Closed Economic Simulations*
2. **Sharp / Falsification-Forward:**  
   *Do Agent Swarms Scale or Compound? Counterfactual Accounting of Multi-Agent Economies in OpenERiDU*
3. **Dataset / Organism Framing:**  
   *OpenERiDU: A Deterministic Economic Testbed for World-Matched Swarm Scaling and Persistent Machine Institutions*

### Draft Abstract Skeleton (Placeholder Slots Marked `[PENDING: ...]`)
> Evaluating whether multi-agent language model systems achieve genuine collective intelligence requires separating raw compute expansion, accounting artifacts, and active agent recovery from persistent institutional value. We introduce **OpenERiDU**, a CPU-only, strictly deterministic economic simulation benchmark with zero-residual double-entry bookkeeping, bounded observability, voluntary `sleep` (trading active labor for sandboxed **E-10** policy synthesis), and a **zero-LLM Act II counterfactual afterlife** that clones Day-100 states and advances Days 101-400 under exact policy knockouts and horizon-semantics forks. Our archival release spans **264 complete 100-day frontier runs** across 12 model variants from 4 labs (`v11.2-frozen`: 148; `viewer-199`: 199; `expanded-264`: 264) alongside a matched **40-run compact-model cohort** (`Stage B`, Qwen3.5-9B vs. SmolSwarm-9B). We report four core empirical findings: **(1) World-matched scaling parity** $S(N, t)$ and scale-invariant growth-rate retention $\rho_r(N)$ across $N \in \{1..20\}$ `[PENDING: Census final S(N,t), rho_r(N), and disjoint-solo CIs]`; **(2) Zero-LLM Act II persistence** separating capital expansion from static asset liquidation via mandatory 3-way accounting splits `[PENDING: Clockwork final IVA_gain, IVA_buildings, horizon-semantics sensitivity, and 2^N Seat Shapley]`; **(3) Voluntary code-library reuse and communication overhead** `[PENDING: Switchboard final exposed-wake import rate and sol-policyonly-n5-01 n=1 pilot note]`; and **(4) Compact-model capability floors** correcting starting-inventory bias ($I_0 = 86 \cdot N$) relative to passive empty-reply baselines `[PENDING: Ledger final Delta K_t, AV_N, and exact permutation p-values]`. Finally, we release a Harbor-compatible container specification and a seasonally rotated Private-World anti-contamination protocol featuring randomized rule tables, randomized horizons $T \sim U[70, 130]$, and an isomorphic Industrial Supply-Chain second skin.

---

## 2. Explicit Structural Cuts & Demotions vs. Legacy Draft

1. **CUT "The Two Sunrises" Essay (Legacy §1.2, lines 34-41):** Remove entirely from the scientific main paper. Replace with a crisp 1-paragraph problem motivation defining the three measurement confounds: (a) denominator coupling in scaling ratios, (b) active-agent recovery vs. persistent institutions, and (c) inventory/liquidation accounting illusions. (May optionally be archived in a public project blog post, never in the peer-reviewed manuscript.)
2. **DEMOTE `sol-policyonly-n5-01` to an `n=1` Exploratory Pilot:** Never present `sol-policyonly-n5-01` (`+15.95%` D100 / `+34.1%` D400 / `33.8%` vs `15.2%` IVA) as a headline causal finding. Quarantine it inside a short "Exploratory `n=1` Pilot" subsection with explicit note that multi-seed replication is future work.
3. **SEGREGATE Unequal-Seed Cohorts:** Never pool Seed-1-only runs (`Opus 5.6`, `GPT-6.3 Astra`) with 2-seed banks (`v11.2-frozen`) without explicit visual and tabular separation.
4. **REPORT Dual Metrics on Stage B (`X_t` and `Delta K_t`):** Preserve legacy preregistered $X_t = (W_t - W_0) - I_t$ while elevating economically consistent $\Delta K_t = X_t + 86 N$ and passive-baseline Agency Value $\text{AV}_N$ as the primary economic endpoints.
5. **REPLACE "E-11/v11.1" Mixed Labels:** Standardize all cohort references strictly to `v11.2-frozen` (`n=148`), `viewer-199` (`n=199`), `expanded-264` (`n=264`), and `Stage B` (`n=40`), explicitly documenting the `4` excluded smoke runs and `5` censored incomplete runs.

---

## 3. Section-by-Section Outline & Figure Integration (9 Pages Main + Appendix)

### Section 1: Introduction (~1.0 page)
- **1.1** Problem: Why multi-agent LLM scaling claims require deterministic counterfactuals and zero-residual accounting.
- **1.2** Summary of 6-point unique contribution (explicitly citing priority concessions to `SwarmWorld`, `RELIC`, `CooperBench`, and `Kim et al.`).
- **1.3** Snapshot of benchmark cohorts (`264` frontier + `40` Stage B).

### Section 2: Related Work & Priority Boundaries (~1.0 page)
- **2.1** Multi-Agent Scaling Laws & Coordination Loss (`Kim et al. 2025/2026`, `CooperBench`, `Tran & Kiela 2026`, `MAST`, `Schaeffer et al. 2023`, `Ringelmann`).
- **2.2** Stigmergic & Executable Governance (`SwarmWorld`, `RELIC`/`Agentic Sociology`, `Decentralized Agent Swarms`, `Factorio Learning Environment`, `CoffeeBench`, `GovSim`).
- **2.3** Counterfactual Credit & Multi-Agent Post-Training (`COMA`, `Difference Rewards`, `CoMO`, `MPT` [preprint], `Hydra 1 Flash`, `SmolSwarm`, `AI Economist`, `Melting Pot 2.0`).
- **Table 1:** Compact **SwarmWorld / RELIC / OpenERiDU Boundary Matrix** (from `literature_positioning.md`).

### Section 3: The OpenERiDU Environment & Act II Fork Protocol (~1.5 pages)
- **Figure 1 (`figures/fig1.pdf`):** **Architectural & Experimental Protocol Diagram** (Act I Days 1-100 Active Inference + Act II Days 101-400 Zero-LLM Counterfactual Fork across 4 conditions + Seat Shapley).
- **3.1** Zero-Residual Economic Substrate, Production DAG, and Reference Pricing.
- **3.2** Bounded Visibility, Voluntary `sleep` (Labor vs. Capital), and the Sandboxed E-10 Language.
- **3.3** Act II Counterfactual Conditions (`shipped_d400`, `true_horizon`, `rolling_30d`, `guard_neutralized`, `program_deleted`) and Unified `IVA` Formulas (`IVA_gain`, `IVA_total`, `IVA_buildings`).
- **3.4** Four-Layer Observable Ledger (`Talk`, `Policy Web`, `Direct Trade`, `Auto Trade`).

### Section 4: Benchmark Corpus, Controls & Statistical Protocol (~1.0 page)
- **4.1** Cohort Taxonomy (`v11.2-frozen` `n=148`, `viewer-199` `n=199`, `expanded-264` `n=264`, `Stage B` `n=40`, plus `4` smoke and `5` censored runs).
- **4.2** Effective Generated Work ($W_{\text{eff}}$) vs. Cached Prompt Reads (`Zhou et al. 2026`).
- **4.3** Reference Controls (`passive_null` empty-reply floor, `StewardCastle` deterministic bot) and Clustered Bootstrap / Exact Permutation Protocol.
- **Table 2:** Complete Model × Cohort × Seed Matrix (`[PENDING: Ledger final reconciliation]`).

### Section 5: Empirical Results & Falsification Audit (~3.0 pages)
- **5.1 World-Matched Scaling Parity & Growth-Rate Retention (`Figure 2`):**
  - `[PENDING: Census fig2 — S(N, t) horizon-indexed curves across N=1..20, disjoint split-solo normalization, rho_r(N), and Guild-Hall ignition lag]`.
- **5.2 Act II Zero-LLM Institutional Persistence & Horizon-Semantics Audit (`Figure 3`):**
  - `[PENDING: Clockwork fig3 — IVA_gain vs IVA_buildings, 4 horizon-semantics forks, 3-way accounting split distinguishing Capital Expansion vs Asset Liquidation]`.
- **5.3 Exact Seat-Program Shapley & Epistasis (`Figure 4`):**
  - `[PENDING: Clockwork fig4 — 2^N coalition Shapley decomposition, pairwise epistasis I_ij, and 1-rule transplant results]`.
- **5.4 Multi-Layer Network Topology & Voluntary Code-Library Reuse (`Figure 5`):**
  - `[PENDING: Switchboard fig5 — Talk vs Policy Web vs Trade centrality, voluntary foreign library import rate, and quarantined n=1 sol-policyonly-n5-01 pilot note]`.
- **5.5 Compact-Model Capability Floor & Effective-Work Frontier (`Figure 6`):**
  - `[PENDING: Ledger fig6 — Stage B Qwen3.5-9B vs SmolSwarm-9B paired seeds 311..320 with Delta K_t, X_t, AV_N, and frontier W_eff efficiency]`.
- **Table 3:** Master Claims & Falsification Gate Ledger (`SURVIVED` / `REVISED` / `DEMOTED` / `FALSIFIED`) `[PENDING: Final Neon synthesis]`.

### Section 6: Anti-Contamination Protocol & Benchmark Packaging (~0.75 page)
- Harbor-compatible `openeridu-task/` container spec (`network_access = false`, deterministic verifier).
- Private-World Protocol: randomized rule tables, randomized horizons $T \sim U[70, 130]$, isomorphic Industrial Supply-Chain second skin, seasonal rotation.
- Alignment with Google DeepMind's AGI Cognitive Framework (`Burnell et al. 2026`, 5 operational faculties).

### Section 7: Limitations, Threats to Validity & Reproducibility (~0.75 page)
- Static reference pricing sensitivity ($\alpha \in [0, 1]$ sweep).
- Single-seed frontier cohorts (`Opus 5.6`, `GPT-6.3 Astra`) and `agy` reasoning-token bracketing `[W_low, W_high]`.
- Exact SHA-256 engine pinning, read-only SQLite reproducibility, zero-paid-LLM verification suite.

### Appendix
- A. Full `claims_ledger.csv` & Falsification Test Details
- B. E-10 Language Grammar & AST Metering Specification
- C. Exact `references.bib` Audit Summary (`bib_audit.csv` + `verified_additions.bib`)
- D. Harbor `task.toml`, `Dockerfile`, and Verifier JSON Schema
- E. Full `v11.2-frozen` vs `expanded-264` Sensitivity Tables
