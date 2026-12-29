# NeurIPS / ICLR Paper Reproducibility and Artifact Checklist

**Paper:** *When the Minds Go Quiet: Horizon-Dependent Collective Scaling and Counterfactual Institutional Persistence in Multi-Agent LLM Economies* (`docs/paper/OPEN_ERIDU_PAPER_V2.md`, `docs/paper/references_v2.bib`)  
**Updated:** December 29, 2026  
**Product Taxonomy:** Open ERiDU (research initiative), Project ERiDU (experimental environment), ERiDU Explorer (interactive 3D viewer at `https://openeridu.com`), Headcount Bench (benchmark)  
**Engine Immutability Pin:** `rules_sha256 = bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350` (standard `castle` preset; `eridu/` immutable)  
**Frozen Evidence Base:** Scientific Release of December 23, 2026 (`research-runs/eridu-scientific-release/`, 304 complete 100-day trajectories: 264 frontier + 40 Stage B compact-model runs). Post-freeze extensions (December 25 to 29, 2026) appear only in Appendix E and are never pooled with the frozen corpus.

---

## 1. NeurIPS / ICLR Paper Checklist Responses

### 1. Claims
- **Question:** Do the main claims made in the abstract and introduction accurately reflect the paper's contributions and scope?
- **Answer:** `[Yes]`
- **Justification:** Every empirical claim in the Abstract and Sections 1 through 5 maps to an entry (`C-01` through `C-20`) in `research-runs/eridu-scientific-release/claims_ledger.csv` with explicit status (`survived`, `revised`, `demoted`, or `falsified`) and evidence path (Table B2). Frontier analyses are exploratory and explicitly separated from confirmatory paired-seed Stage B inference (40 exact-BF16 runs on seeds 311 to 320 with exact `2^10 = 1,024` sign-flip permutation `p`-values). Post-freeze extensions (December 25 to 29, 2026) carry no claim identifier and appear only in Appendix E or explicitly marked passages.

### 2. Limitations
- **Question:** Does the paper discuss the limitations of the work performed by the authors?
- **Answer:** `[Yes]`
- **Justification:** Section 6.2 details nine core limitations: uneven replication (including single-seed frozen Opus 5.6 and single-solo post-freeze GPT-6.3 Astra), exploratory frontier design, client-harness confounding across laboratories, one guided run (`neon-gen1-n10-s101`) inside a pooled estimate (with sensitivity checks showing unchanged conclusions), single-run frozen no-chat pilot, fixed reference prices, counterfactual dependency-graph assumptions, wall-clock censoring (3 of 52 deletion pairs and 12 of 128 horizon branches), and provider-specific token metering.

### 3. Theory Assumptions and Proofs
- **Question:** For each theoretical result, does the paper provide the full set of assumptions and a complete (and correct) proof?
- **Answer:** `[NA]`
- **Justification:** This is an empirical, methodological, and systems contribution. Exact accounting identities ($W_t = B_t + C_t + I_t$, three-way split $\Delta S_{\text{prog}} = \Delta B + \Delta C + \Delta I$, exact $2^5$ Shapley efficiency, and the Stage B $\Delta K_t = X_t + 86N$ starting-inventory correction) are stated in full and verified programmatically to zero integer residual across 264 of 264 frontier runs and 52 of 52 audited replay pairs.

### 4. Experimental Result Reproducibility
- **Question:** Does the paper fully disclose all the information needed to reproduce the main experimental results of the paper to the extent that it affects the main claims and/or conclusions?
- **Answer:** `[Yes]` (for all counterfactual, statistical, and accounting results); `[Partially]` (for live hosted-model Act I trajectories, since third-party hosted weights may change or be withdrawn; we therefore release the complete SQLite journals and exported summaries).
- **Justification:** Sections 2 and 5.3, Appendices B through E, `research-runs/eridu-scientific-release/endpoint_dictionary.md`, and Section 3 below provide complete offline replay scripts, pinned dependencies (`pyproject.toml`), exact decoding parameters for Stage B (`vLLM 0.35.0`, unquantized BF16, temperature 1.0, top-p 1.0, top-k 40, thinking disabled, 8,192 max output tokens), and exact seed sets.

### 5. Open Access to Data and Code
- **Question:** Does the paper provide open access to the data and code, with sufficient instructions to faithfully reproduce the main experimental results?
- **Answer:** `[Yes]`
- **Justification:** The frozen simulation engine (`eridu/`), deterministic baselines (`eridu/bots.py`), audit and counterfactual replay scripts (`eridu/audit.py`, `tools/machine_only.py`, `tools/machine_only_fast.py`, `tools/fast_sim/`, `research-runs/eridu-scientific-release/`), derived CSV/JSON evidence tables, Croissant 1.0 metadata (`docs/paper/openeridu_croissant.json`), and ERiDU Explorer interactive viewer (`https://openeridu.com`) are released under the MIT license (`LICENSE`). All counterfactual and statistical reproductions run offline with zero API keys.

### 6. Experimental Setting / Details
- **Question:** Does the paper specify all the training and test details (e.g., data splits, hyperparameters, how they were chosen, type of optimizer, etc.) necessary to understand the results?
- **Answer:** `[Yes]`
- **Justification:** Sections 2 and 5.3, `endpoint_dictionary.md`, and Appendices B through E specify all cohort boundaries, prompt framing hashes, team sizes $N \in \{1, 2, 3, 5, 10, 20\}$, seed sets, Act II replay conditions (`shipped_d400`, `true_horizon`, `rolling_30d`, `guard_neutralized`, `program_deleted`), and Stage B inference settings.

### 7. Experiment Statistical Significance
- **Question:** Does the paper report error bars suitably and correctly defined or other appropriate information about the statistical significance of the experiments?
- **Answer:** `[Yes]`
- **Justification:** Every table states its exact interval type and scope: solo-conditional bootstrap 95% CIs (explicitly noting exclusion of team-side variance), within-seed clustered bootstrap intervals for growth-rate retention, tie-aware permutation nulls for multilayer network audits, and exact two-sided `2^10` sign-flip permutation `p`-values for Stage B. Single-seed cohorts carry no interval or are marked with a dagger. No multiple-comparison correction is applied to exploratory frontier analyses.

### 8. Experiments Compute Resources
- **Question:** For each experiment, does the paper provide sufficient information on the computer resources (type of compute workers, memory, time of execution) needed to reproduce the experiments?
- **Answer:** `[Partially]`
- **Justification:** Stage B ran on a single NVIDIA RTX PRO 6000 Blackwell GPU (`vLLM 0.35.0`, unquantized BF16). All counterfactual replays run on CPU with zero inference; per-branch runtimes appear in the released tables, and engine latency benchmarks (legacy Python vs. `FastEngine` vs. native Rust `eridu-sim`) are documented in Appendix E.5 and `docs/FAST_SIM_AND_UNIMPLEMENTED_WINS.md`. Per-run committed wakes and generated token bounds for all 264 frontier runs are recorded in `research-runs/eridu-scientific-release/ledger/resource_ledger.csv`; provider-side serving hardware is unknown.

### 9. Code of Ethics
- **Question:** Does the research conducted in the paper conform, in every respect, with the NeurIPS Code of Ethics?
- **Answer:** `[Yes]`
- **Justification:** Section 6.3 documents that the environment is strictly synthetic, with no human participants, personal data, real funds, or external network actions.

### 10. Broader Impacts
- **Question:** Does the paper discuss both potential positive societal impacts and negative societal impacts of the work performed?
- **Answer:** `[Yes]`
- **Justification:** Section 6.3 discusses oversight benefits (detecting when unattended agent programs stop, liquidate, or compound, and showing why chat logs and centrality are weak monitors) alongside dual-use persistence risks, mitigated by confining execution to a closed synthetic economy.

### 11. Safeguards
- **Question:** Does the paper describe safeguards that have been put in place for responsible release of data or models that have a high risk for misuse?
- **Answer:** `[NA]`
- **Justification:** No model weights are released, and E-10 policies execute only inside the sandboxed synthetic economy.

### 12. Licenses for Existing Assets
- **Question:** Are the creators or original owners of assets (e.g., code, data, models), used in the paper, properly credited and are the license and terms of use explicitly mentioned and properly respected?
- **Answer:** `[Yes]`
- **Justification:** All 58 cited works in `docs/paper/references_v2.bib` and all external models (`Qwen/Qwen3.5-9B`, `HuggingFaceSwarms/SmolSwarm-9B`, hosted frontier models) are credited accurately. Project code and derived tables are MIT-licensed (`LICENSE`), with viewer asset provenance in `PROVENANCE.md`. Redistribution of hosted-model transcripts remains subject to each provider's terms.

### 13. New Assets
- **Question:** Are new assets introduced in the paper well documented and is the documentation provided alongside the assets?
- **Answer:** `[Yes]`
- **Justification:** All frozen release artifacts (`manifest.json`, `endpoint_dictionary.md`, `claims_ledger.csv`, `ledger/errata_ledger.csv`, `ledger/master_corpus_264.csv`, `ledger/stage_b_audit.csv`), post-freeze audit JSONs (`docs/analysis/`), and Croissant 1.0 metadata (`docs/paper/openeridu_croissant.json`) are documented with schemas and verified SHA-256 digests below.

### 14. Crowdsourcing and Research with Human Subjects
- **Question:** For crowdsourcing experiments and research with human subjects, does the paper include the full text of instructions given to participants and screenshots, if applicable, as well as details about compensation?
- **Answer:** `[NA]`
- **Justification:** No human-subjects or crowdsourcing experiments were performed.

### 15. Institutional Review Board (IRB) Approvals or Equivalent
- **Question:** Does the paper describe potential risks incurred by study participants, whether such risks were disclosed to the subjects, and whether Institutional Review Board (IRB) approvals were obtained?
- **Answer:** `[NA]`
- **Justification:** No human participants were involved.

### 16. Use of Language Models
- **Question:** Is the use of language models declared?
- **Answer:** `[Yes]`
- **Justification:** Language models are the primary objects of study. Language-model agents were also used to write and execute audit scripts, verify numerical consistency against disk artifacts, and assist with drafting; every reported number is grounded directly in released artifacts, and the authors take full responsibility for all content.

---

## 2. Verified Artifact and Cryptographic Digest Registry

Every path, byte size, and SHA-256 digest below was verified directly on disk on December 29, 2026.

| Artifact Path | Role | Size (Bytes) | Verified SHA-256 Digest |
|---|---|---:|---|
| `eridu/` (frozen engine modules) | Immutable deterministic engine (`castle` standard preset) | Frozen | `bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350` (`rules_sha256`) |
| `research-runs/eridu-scientific-release/manifest.json` | Frozen Dec 23 inventory of 280 run directories (264 frontier complete) | `255,048` | `bc0d74e667d4cfb21075bfb55800932bc75f93fbc2bb392e21dba91e3f50ec6e` |
| `research-runs/eridu-scientific-release/endpoint_dictionary.md` | Frozen definitions of cohorts, endpoints, and replay conditions | `10,501` | `0c480953e1e83830e35c32dfb85a945d1056b3a0ba611782592047a9f7bc5a9c` |
| `research-runs/eridu-scientific-release/claims_ledger.csv` | Audited status (`C-01` to `C-20`) and evidence paths | `10,390` | `5d2aa815d0a5a25d6c71620beb542fe09e4da27ff994eda68146d2817e9c62cd` |
| `research-runs/eridu-scientific-release/ledger/master_corpus_264.csv` | 264 complete 100-day frontier runs with provenance hashes | `91,909` | `6558fb59b52611eeb2ceb21402eb0965e34b9d324e39be6ed36fdbc15fbc63a0` |
| `research-runs/eridu-scientific-release/ledger/stage_b_audit.csv` | 40 paired BF16 Stage B compact-model runs | `11,985` | `3d5f561a33059d128a79a0b2e768a79894cf3be0f97ac49196c8d1831196a66b` |
| `docs/analysis/frontier_scaling_2026_12_26.json` | Post-freeze Dec 26 scaling, replication, and governance audit | `167,403` | `ba9b7a24575ce3cd779f59ebc87c30a63091a1034a3bc139152bb971a0e03803` |
| `docs/analysis/act2_3way_backfill_2026_12_27.json` | Post-freeze Dec 27 3-way Act II counterfactual backfill (36 runs) | `140,021` | `7e2a0cb754a7bd5f9da7f1b463897dd25cdd261bbffd0514bbfc87158ef7fe28` |
| `pyproject.toml` | Pinned Python analysis and test environment specification | `1,124` | `296f122e739d910588c671007e78112d59182c6bbca7ac5d4ff80d95b55d5ed4` |

Additional SHA-256 digests for all 14 frozen Scientific Release CSV/JSON files are recorded in `docs/paper/openeridu_croissant.json`.

---

## 3. Verified Offline Reproduction Commands

All commands below run deterministically offline without live API keys.

### 3.1 Environment Installation
```bash
pip install -e ".[analysis]"
```

### 3.2 Core Engine, E-10 Language, and Fast Simulator Parity Tests
```bash
python -B -m pytest tests/test_engine.py tests/test_machine_policies.py tests/test_machine_signals.py tests/test_program_steps.py tests/test_library.py tests/test_manual_examples.py tests/test_fast_sim.py -v -p no:cacheprovider
```

### 3.3 Frozen Scientific Release Reproduction (304-Trajectory Corpus)
```bash
# Scaling parity, growth-rate retention, and split-bank denominator check
python research-runs/eridu-scientific-release/census/census_01_extract_and_curves.py
python research-runs/eridu-scientific-release/census/census_02_growth_and_lag.py
python research-runs/eridu-scientific-release/census/census_03_denominator_and_controls.py

# Three-way Act II split, horizon counterfactuals, Shapley values, transplants
python research-runs/eridu-scientific-release/clockwork/task1_3way.py
python research-runs/eridu-scientific-release/clockwork/task2_horizon_counterfactuals.py
python research-runs/eridu-scientific-release/clockwork/task3_shapley_factorial.py
python research-runs/eridu-scientific-release/clockwork/task4_transplant.py

# Multilayer network nulls, reuse exposure, rule grafts, and Stage B audit
python research-runs/eridu-scientific-release/switchboard/01_multilayer_network_audit.py
python research-runs/eridu-scientific-release/switchboard/02_reuse_exposure_audit.py
python research-runs/eridu-scientific-release/switchboard/05_h9_graft_value.py
python research-runs/eridu-scientific-release/ledger/audit_stage_b.py
```

### 3.4 Post-Freeze Extension Audits and Fast Act II Replay
```bash
# Frontier scaling & C3 governance audit
cd research-runs/frontier-scaling-2026-12-26
python extract_runs.py heads
python extract_runs.py deep
python extract_runs.py c3
python build_audit.py

# Fast Act II zero-inference replay (Rust eridu-sim with FastEngine fallback)
cd ../..
python tools/machine_only_fast.py runs/astra63-castle-n20-01 --to 400
```

---

## 4. Authoritative Paper Artifact Map (`docs/paper/`)

| File | Description |
|---|---|
| `docs/paper/OPEN_ERIDU_PAPER_V2.md` | Authoritative manuscript (frozen Dec 23 304-trajectory corpus + Appendix E Dec 25 to 29 extensions) |
| `docs/paper/references_v2.bib` | Verified BibTeX bibliography (58 unique entries, ASCII hyphens only) |
| `docs/paper/openeridu_croissant.json` | MLCommons Croissant 1.0 dataset metadata with verified SHA-256 digests |
| `docs/paper/REBUTTAL_AND_REVIEWER_FAQ.md` | Structured reviewer FAQ and rebuttal guide aligned to `OPEN_ERIDU_PAPER_V2.md` |
| `docs/paper/NEURIPS_REPRODUCIBILITY_CHECKLIST.md` | NeurIPS / ICLR reproducibility checklist and verified SHA-256 artifact registry |
