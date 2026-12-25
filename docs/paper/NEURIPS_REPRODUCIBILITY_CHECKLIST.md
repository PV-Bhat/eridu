# NeurIPS / ICLR Paper Reproducibility and Artifact Checklist

**Paper:** *Open Eridu: Measuring Collective Intelligence and Persistent Machine Institutions in Multi-Agent Economies* (`docs/paper/OPEN_ERIDU_PAPER_DRAFT.md`, `docs/paper/OPEN_ERIDU_PAPER_APPENDIX.md`, `docs/paper/references.bib`)  
**Engine Immutability Pin:** `rules_sha256 = bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350` (`v11.1` `castle` preset)  
**Canonical Audited Release:** `rel_20261206T130809Z_8db7375e` (`v11.2.0`, `publication_mode = canonical_complete`)

---

## 1. NeurIPS / ICLR Paper Checklist Responses

### 1. Claims
- **Question:** Do the main claims made in the abstract and introduction accurately reflect the paper's contributions and scope?
- **Answer:** `[Yes]`
- **Justification:** Every quantitative claim in the Abstract and Section 1 matches exact tables in Section 5 and Appendices B and D. Exploratory/descriptive frontier claims (`199` complete runs; `v11.2` `n = 148` audited subset) are explicitly separated from confirmatory paired-seed inference (`40` Stage B exact-BF16 runs on seeds `311..320` with exact `2^10 = 1,024` sign-flip permutation `p`-values). Nuances are foregrounded directly alongside headline numbers (`6 / 24` solo-conditional CIs overlapping `1.00x`, `39 / 40` Stage B process-gate pass with exact disclosure of the single `0`-policy run, and `8` administratively censored Astra Act II trajectories).

### 2. Limitations
- **Question:** Does the paper discuss the limitations of the work performed by the authors?
- **Answer:** `[Yes]`
- **Justification:** Section 7 explicitly details six core limitations: (1) exploratory scope of the archived frontier corpus and exclusion of swarm-side variance in solo-conditional CIs at `n = 2`; (2) calendar-time campaign cohort separation (`2026-11-25..29` vs. `2026-12-01..03`) and unverified requested-only Codex pins (`9,702` attempt rows); (3) Anthropic CLI minimal input-token reporting and `76 / 29,711` missing usage receipts; (4) `MAX_BUILDING_DAYS = 500,000` administrative censoring on `8` high-growth Astra runs; (5) non-spatial economic engine vs. spatial 3D projection honesty; and (6) `enable_thinking = false` scope of the 9B Stage B experiment.

### 3. Theory Assumptions and Proofs
- **Question:** For each theoretical result, does the paper provide the full set of assumptions and a complete (and correct) proof?
- **Answer:** `[NA]`
- **Justification:** This paper is an empirical, methodological, and systems contribution. Formal accounting identities (wealth conservation, zero-residual three-level national accounts, `seat_node_budget(N) = max(1, 130,000 // N)`, and Zero-Policy `IVA`) are explicitly specified in Section 3 and Appendices A and B and verified programmatically across `148 / 148` runs with exact `0` integer residual.

### 4. Experimental Result Reproducibility
- **Question:** Does the paper fully disclose all the information needed to reproduce the main experimental results of the paper to the extent that it affects the main claims and/or conclusions?
- **Answer:** `[Yes]`
- **Justification:** Section 4, Appendix A, Appendix D, and Section 2 of this checklist document the frozen engine SHA-256, exact `v11.2` cryptographic verification pipeline (`python -B -m tools.v11_2.cli --verify` and `--verify-numerical`), pinned Python dependencies (`pyproject.toml`), exact Hugging Face revision SHAs (`Qwen/Qwen3.5-9B` `c2022362...`, `HuggingFaceSwarms/SmolSwarm-9B` `55ca9d12...`), `vLLM 0.35.0` unquantized `bfloat16` flags, decoding hyperparameters, and exact paired seed ranges (`{1, 2}` frontier; `311..320` Stage B).

### 5. Open Access to Data and Code
- **Question:** Does the paper provide open access to the data and code, with sufficient instructions to faithfully reproduce the main experimental results?
- **Answer:** `[Yes]`
- **Justification:** All simulation engine modules (`eridu/`), deterministic bot baselines (`eridu/bots.py`), audit/replay tools (`eridu/audit.py`, `tools/machine_only.py`, `tools/fast_sim/`), `v11.2` verification suite (`tools/v11_2/`), Stage B evaluation harness (`tools/colab_smolswarm_eval.py`, `tools/run_policy_only_exp.py`, `tools/analyze_smolswarm_transfer.py`), `199`-run corpus JSON, `40`-run Stage B report JSON, `7` `v11.2` CSV evidence tables, and Project ERiDU 3D Observatory source code reside in the public repositories under the MIT license (`LICENSE`). Note that regenerating live frontier API runs requires third-party provider credentials, whereas full statistical, national-accounts, replay, and Act II verification runs strictly offline from archived artifacts with zero API keys.

### 6. Experimental Setting / Details
- **Question:** Does the paper specify all the training and test details (e.g., data splits, hyperparameters, how they were chosen, type of optimizer, etc.) necessary to understand the results?
- **Answer:** `[Yes]`
- **Justification:** Section 4 and Appendix D provide complete evaluation splits, seed pairing (`311..320`), decoding parameters (`temperature = 1.0`, `top_p = 1.0`, `top_k = 40`, `enable_thinking = false`, `max_model_len = 65,536`, `max_tokens = 8,192`), `policyonly` runner patching details, and all `6` process-gate criteria.

### 7. Experiment Statistical Significance
- **Question:** Does the paper report error bars suitably and correctly defined or other appropriate information about the statistical significance of the experiments?
- **Answer:** `[Yes]`
- **Justification:** Every primary claim reports exact sample sizes `n` alongside explicit uncertainty intervals: solo-conditional `B = 10,000` bootstrap 95% CIs (Table 1, noting exclusion of swarm-side variance at `n = 2`), `t`-based 95% CIs on Act II regime multipliers (Table 3), cluster-robust run-level 95% CIs and IQRs on multi-layer network divergence and Spearman correlations (Table 4), and exact two-sided `t` 95% CIs (`df = 9`) plus exact `2^10 = 1,024` block sign-flip permutation `p`-values across all Stage B endpoints (Tables 6 and 7).

### 8. Experiments Compute Resources
- **Question:** For each experiment, does the paper provide sufficient information on the computer resources (type of compute workers, memory, time of execution) needed to reproduce the experiments?
- **Answer:** `[Yes]`
- **Justification:** Appendix E.1 tabulates exact hardware (`1x NVIDIA RTX PRO 6000 Blackwell Server Edition`, `101.97 GB` VRAM), software stack (`vLLM 0.35.0`, `Python 3.12.10`), committed wakes (`38,583` frontier; `8,740` Stage B), output and total tokens (`122.69M` frontier output; `4.47M` output / `121.43M` total Stage B), and cumulative wall/API hours (`388.94` API call-hours; `13.43` cumulative Stage B run-hours executed concurrently in `< 4` GPU wall-hours; `< 3` local CPU hours for offline audits).

### 9. Code of Ethics
- **Question:** Does the research conducted in the paper conform, in every respect, with the NeurIPS Code of Ethics?
- **Answer:** `[Yes]`
- **Justification:** Confirmed in Appendix E.3: strictly synthetic multi-agent simulations with zero human PII, zero real-world financial or network execution, and full disclosure of limitations and provenance.

### 10. Broader Impacts
- **Question:** Does the paper discuss both potential positive societal impacts and negative societal impacts of the work performed?
- **Answer:** `[Yes]`
- **Justification:** Appendix E.2 discusses positive impacts (multi-layer observability tools and zero-risk institutional testing) alongside potential dual-use risks (autonomous persistence and reduced-oversight software fleets) and concrete sandboxing/visual-honesty safeguards.

### 11. Safeguards
- **Question:** Does the paper describe safeguards that have been put in place for responsible release of data or models that have a high risk for misuse?
- **Answer:** `[NA]`
- **Justification:** The paper releases no high-risk pretrained weights or dual-use cyber/bio datasets; all released data consist of deterministic economic simulation logs and open evaluation harnesses sandboxed to a closed 9-good game economy (Appendix E.2).

### 12. Licenses for Existing Assets
- **Question:** Are the creators or original owners of assets (e.g., code, data, models), used in the paper, properly credited and are the license and terms of use explicitly mentioned and properly respected?
- **Answer:** `[Yes]`
- **Justification:** All external models (`Qwen/Qwen3.5-9B`, `HuggingFaceSwarms/SmolSwarm-9B`, frontier provider models) and cited works (`43` verified BibTeX entries in `docs/paper/references.bib`) are credited accurately; `Eridu-e11` and `Eridu` viewer assets are licensed under MIT (`LICENSE`) with visual asset provenance documented in `PROVENANCE.md`.

### 13. New Assets
- **Question:** Are new assets introduced in the paper well documented and is the documentation provided alongside the assets?
- **Answer:** `[Yes]`
- **Justification:** New benchmark datasets (`eridu-all-runs-corpus.json`, `stage_b_policyonly_report.json`), sealed `v11.2` analytical tables (`docs/v11.2/`), Episode 1 verified manifest (`ep1.json`) and progressive `.epack` bundle (`ep1-faststart.epack`), and paper artifacts (`docs/paper/`) are fully documented with schemas, SHA-256 digests, and automated verification scripts below.

### 14. Crowdsourcing and Research with Human Subjects
- **Question:** For crowdsourcing experiments and research with human subjects, does the paper include the full text of instructions given to participants and screenshots, if applicable, as well as details about compensation?
- **Answer:** `[NA]`
- **Justification:** No human-subjects or crowdsourcing experiments were performed for this paper; future spatial-observatory HCI studies are scoped as follow-on work subject to ethics review (Section 6.2, Appendix E.3).

### 15. Institutional Review Board (IRB) Approvals or Equivalent
- **Question:** Does the paper describe potential risks incurred by study participants, whether such risks were disclosed to the subjects, and whether Institutional Review Board (IRB) approvals were obtained?
- **Answer:** `[NA]`
- **Justification:** No human subjects participated in this work (Appendix E.3).

---

## 2. Verified Artifact and Cryptographic Digest Registry

Every path, byte size, and SHA-256 digest below was verified directly on disk across the `Eridu-e11` (engine and research archive) and `Eridu` (3D Observatory viewer) workspaces.

### 2.1 Core Sealed Engine, Corpus, and Experimental Reports

| Artifact Path | Role | Size (Bytes) | Verified SHA-256 Digest |
|---|---|---:|---|
| `Eridu-e11/eridu/_SOURCES` (`10` modules) | Frozen `v11.1` `castle` deterministic engine | 10 modules | `bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350` (`rules_sha256`) |
| `Eridu-e11/docs/v11.2/CURRENT_RELEASE.json` | Sealed `v11.2` active release pointer (`rel_20261206T130809Z_8db7375e`) | `377` | `ab52a8d6070c1308ee077227bb08f18af3b80d88c2fd741a925e7c60291e3ffe` |
| `Eridu-e11/docs/v11.2/releases/rel_20261206T130809Z_8db7375e/release_manifest.json` | Immutable 15-file `v11.2` cryptographic release manifest | Sealed | `a0bd812602478f95cc9c89b897ed4ad4357646c4b7a0c60a2a395d7671daf8e7` |
| `Eridu-e11/docs/v11.2/eridu-v11.2-results.json` | Full Pillar A/B/C structured numerical results (`148` audited runs) | `1,870,108` | `0eabadc64cf89f2634b5e7293a6e5f396c7488c68be931c7926b341daddd8d28` |
| `Eridu-e11/docs/v11.2/v11.2-analysis-report.md` | Canonical `v11.2` Pillar A/B/C scientific report | `47,646` | `90323fdc88a6b41a31b7781352805acb916a4ed014f013f29517bcd1ca5074bd` |
| `Eridu-e11/docs/eridu-v11-corpus.json` | Tracked `v11` historical corpus JSON (checkout raw) | `1,526,859` | `e0fe0715e102d73625327eba7f6129d4ebab867a3fd5b2ce7be36aa16f9c9656` |
| `Eridu/viewer/public/corpus/eridu-all-runs-corpus.json` | Complete `199`-run frontier corpus (`149` std, `50` contrib, `179` Act II) | `797,288` | `3276080421cad622f61c6431851f916cd46af7ab0e408a99045efd10bd0a663f` |
| `Eridu-e11/runs/stage_b_policyonly/stage_b_policyonly_report.json` | Complete `40`-run BF16 `Qwen3.5-9B` vs. `SmolSwarm-9B` report | `195,986` | `6ca055db918efcc8c56e1c6452224b38906f995a29b7260b86dd587c53d0dc1f` |
| `Eridu-e11/pyproject.toml` | Pinned Python analysis and test environment specification | `1,124` | `296f122e739d910588c671007e78112d59182c6bbca7ac5d4ff80d95b55d5ed4` |
| `Eridu/viewer/public/episodes/ep1.json` | Verified Episode 1 manifest (`astra-castle-n20-02`, `69/69` checks) | `30,804` | `1865c1eb41b59b48ed394a6506d8a7784223ab0bf8416ff2aef7b5937e4fd2aa` |
| `Eridu/viewer/public/episodes/ep1-faststart.epack` | Progressive 18-key-day Episode 1 fast-start replay pack (gzip-9) | `2,305,426` | `823b2302cc8c4a5f3147fd96a7ee57ed7d9dfb90ba85e2978aeee5e3ff6abffa` |

### 2.2 Sealed `v11.2` Per-Run CSV Evidence Tables (`Eridu-e11/docs/v11.2/tables/`)

| Evidence Table | Verified SHA-256 Digest |
|---|---|
| `docs/v11.2/tables/runs_master.csv` | `91ea5f61fc4f856659d5549b9bbd4caf992217f70a55d13dea7c5c01b053c184` |
| `docs/v11.2/tables/scaling_synergy.csv` | `72d050c0891844d438d557e87dd2d9a6b6370ee8cfaa7d12cffed98ad6352caa` |
| `docs/v11.2/tables/wealth_accounting.csv` | `ed794aa272a336d437aa54fde9fb353299f3b0a04e93147888d23786b9707d06` |
| `docs/v11.2/tables/resource_frontier.csv` | `44ec1d6f0896c6d8dad43c0b7a950bdd0f68db28d180518763bbdcd4a9a615a4` |
| `docs/v11.2/tables/channel_diagnostics.csv` | `b27806f206d528f3c5043b1f7eb31716b174b8f945a473dda7b7ac8c153a8e53` |
| `docs/v11.2/tables/heterogeneity.csv` | `62e74bd460afb35226559995033cb8365eb9c9fbc5808d0111ecda35f6a05c63` |
| `docs/v11.2/tables/act2_persistence.csv` | `c63a71c2c98dd6dc31105354561340715ae842da26b5d2a223c78141f57f5464` |

---

## 3. Verified Reproduction Scripts and Commands

All verification commands below run deterministically offline without live API keys.

### 3.1 Pinned Software Runtime (`Eridu-e11`)
- **Python Environment (`pyproject.toml` `[project.optional-dependencies] analysis`):** `Python >= 3.12` (reference build: `Python 3.12.10` on `Windows-11-10.0.26300-SP0`), `tiktoken==0.14.0` (`o200k_base`), `numpy==2.4.4`, `matplotlib==3.11.2`, `pytest==9.1.1`.
- **Install:**
  ```sh
  cd Eridu-e11
  pip install -e ".[analysis]"
  ```

### 3.2 Cryptographic Verification of `v11.2` Pillar A/B/C Results (No `runs/` Archive Required)
- **Strict byte-identity verification against pinned digests and live OLS recomputation (`abs_tol = 1e-12`):**
  ```sh
  python -B -m tools.v11_2.cli --verify
  ```
- **Cross-platform numerical equivalence verification:**
  ```sh
  python -B -m tools.v11_2.cli --verify-numerical --output-dir docs/v11.2
  ```
- **Full `v11.2` acceptance test suite:**
  ```sh
  python -B -m pytest tests/test_v11_2.py -v -p no:cacheprovider
  ```

### 3.3 Engine, E-10 Language, Fast Simulator, and Stage B Verification Scripts (`Eridu-e11`)
- **Core engine, E-10 policies/signals, Library, and manual example tests:**
  ```sh
  python -B -m pytest tests/test_engine.py tests/test_machine_policies.py tests/test_machine_signals.py tests/test_program_steps.py tests/test_library.py tests/test_manual_examples.py -v -p no:cacheprovider
  ```
- **Bit-exact `fast_sim` and counterfactual behavioral genomics tests:**
  ```sh
  python -B -m pytest tests/test_fast_sim.py tests/test_trajectory_genomics.py -v -p no:cacheprovider
  ```
- **Stage B `SmolSwarm-9B` vs. `Qwen3.5-9B` transfer analyzer and unit tests (`tools/analyze_smolswarm_transfer.py`, `tools/colab_smolswarm_eval.py`, `tools/run_policy_only_exp.py`):**
  ```sh
  python -B -m pytest tests/test_analyze_smolswarm_transfer.py -v -p no:cacheprovider
  python -B tools/run_policy_only_exp.py --smoke-test
  ```
- **Deterministic Act II zero-LLM continuation (`tools/machine_only.py`) and offline smoke test (`tools/smoke_test.py`):**
  ```sh
  python -B tools/smoke_test.py
  python -B tools/machine_only.py --help
  ```

### 3.4 Project ERiDU 3D Observatory and Episode Verification (`Eridu/viewer`)
- **Verify Episode 1 archive integrity (`69 / 69` checks against read-only `Eridu-e11/runs`):**
  ```sh
  cd Eridu/viewer
  ERIDU_REPLAY_ROOT=../Eridu-e11/runs node scripts/verify-episode.mjs public/episodes/ep1.json
  ```
- **Verify corpus facts, model cards, release hygiene, and 4K cinema dry-run plan:**
  ```sh
  npx vitest run src/prototype/corpus-facts.test.ts src/prototype/research/model-cards-data.test.ts src/prototype/release-hygiene.test.ts
  node scripts/render-episode-4k.mjs public/episodes/ep1.json --preset 4k --fps 30 --vtt --dry-run
  node scripts/validate-public-release.mjs
  ```

---

## 4. Paper Artifact File Map (`Eridu-e11/docs/paper/`)

| File | Description |
|---|---|
| `docs/paper/OPEN_ERIDU_PAPER_DRAFT.md` | Complete main manuscript (`409` lines, `11,885` words, `7` tables, `43/43` BibTeX keys cited) |
| `docs/paper/references.bib` | Clean verified BibTeX (`43` unique entries, balanced braces, `0` non-ASCII) |
| `docs/paper/OPEN_ERIDU_PAPER_APPENDIX.md` | Technical Appendix A through E (E-10 grammar, `68`-cell 199-run breakdown, `3` verbatim case studies, `40`-run Stage B seed-by-seed table, compute/ethics disclosure) |
| `docs/paper/NEURIPS_REPRODUCIBILITY_CHECKLIST.md` | Complete NeurIPS/ICLR reproducibility checklist and verified SHA-256 artifact registry |
