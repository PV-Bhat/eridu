# Compass (Helium-5) Summary Report

**Swarm Role:** Literature Verification, Benchmark Strategy, Kaggle Fund Package & Figure 1  
**Date:** 2026-12-23  
**Write Directory:** `C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\compass\`  
**Figure Output:** `C:\Users\astro\Desktop\Eridu-e11\research-runs\eridu-scientific-release\figures\fig1.png` & `fig1.pdf`  
**Paid LLM Inference Used:** `0` tokens / `$0.00`  
**Read-Only Compliance:** Zero modifications to `eridu/`, `runs/`, `docs/eridu-v11-corpus.json`, `docs/v11.2/`, or peer worker directories.

---

## 1. Key Bibliography Audit Findings (`bib_audit.csv` + `verified_additions.bib`)

Audited all **43 entries** in `docs/paper/references.bib`:
- **`VERIFIED_PRIMARY`:** **37** entries
- **`REVISED_FIX`:** **2** critical errors caught and fixed with drop-in verified BibTeX replacements in `verified_additions.bib`:
  1. **`MOSAIC` (`references.bib:373-379`, key `microsoft2026mosaic`):** Was listed under author `{Microsoft Research}` with wrong title *MOSAIC: Multi-Scale Orchestrated Scale-Adaptive Inference Control*. Verified NeurIPS 2026 primary record: **Title:** *MOSAIC: Scaling Long-Horizon Language Agents via Multi-Scale Adaptive Inference Control*; **Authors:** Bowei He, Meng Ding, Weixu Zhang, Xunzhuo Liu, Huamin Chen, and Steve Liu (`he2026mosaic`).
  2. **`MPT` (`arXiv:2610.22322`, key `xu2026mpt`):** Title and authors verified (*Learning Self-Orchestration in Decentralized Agent Swarms*, Guowei Xu, Zhenting Qi, Amani Kiruga, Himabindu Lakkaraju, Yilun Du), **but** primary arXiv metadata does **not** confirm ICLR 2027 acceptance. Demoted to `@article` arXiv preprint (Oct 2026) (`xu2026mpt_preprint`).
- **`UNVERIFIED_DROP`:** **4** entries flagged due to missing public persistent identifiers (arXiv/DOI/URL): `openai2026jagged`, `metr2026q4`, `hall2026political_economy`, and `brynjolfsson2026hayek` (must attach verified public URLs/DOIs or drop before camera-ready submission).
- **Verified Missing Precedents Added (`verified_additions.bib`):** 19 `VERIFIED_PRIMARY` entries covering `SwarmWorld (2608.26081)`, `Factorio Learning Environment (2503.09617)`, `CoffeeBench (2606.16613)`, `CooperBench (2601.13295)`, `Decentralized Agent Swarms (2612.31265)`, `Schaeffer et al. (2304.15004)`, `Equal-budget single vs multi-agent (2604.02460)`, `Kim et al. (2512.08296)`, `Burnell, Legg, Botvinick et al. (2605.28405)`, `COMA (Foerster et al. 2018)`, `Difference Rewards (Wolpert & Tumer 2001)`, `The AI Economist (Zheng et al. 2022)`, `Melting Pot 2.0 (Agapiou et al. 2022)`, `GovSim (Piatti et al. 2024)`, `MAST (Cemri et al. 2025)`, `Voyager (Wang et al. 2023)`, `Brooks (1975)`, `Conway (1968)`, `North (1990)`, `Woolley et al. (2010)`, and `Kivela et al. (2014)` (plus `Ostrom 1990/2010` verified already in `references.bib`).

## 2. Google DeepMind x Kaggle $5M Benchmark Fund Findings

- **Verified Program Structure (Dec 2026 launch, `$5M` across 2026-2027, rolling review):**
  - **Sponsorship Track:** Eligible for universities, faculty, students, and non-profit institutions (preferred route via university/non-profit fiscal sponsor such as DTU or academic lab partner).
  - **Partnerships Track:** For-profit commercial collaborations.
  - Provides flexible funding, Google-scale compute, free model inference, and direct collaboration with Google DeepMind Researchers and Forward-Deployed Engineers (FDEs).
- **RFB Alignment:** Directly targets Priority Category 5 (**Agentic Behaviors: Multi-agent coordination and swarms**, non-gameable post-state verification, anti-gaming resistance).
- **Cognitive Profile Mapping:** Mapped onto 5 faculties from Google DeepMind's `arXiv:2605.28405` (*Executive Function, Metacognition, Social Cognition, Learning, Attention*).
- **Proposed Ask:** **`$150,000`** direct funding (12 months, 4 milestones) + **`500M` newly generated evaluation tokens** (itemized from Helium/Sol effective-work budgets) + **Kaggle FDE collaboration**.

## 3. Deliverables Created

1. `compass/bib_audit.csv` -- Line-by-line audit of all 43 `references.bib` entries (`37` `VERIFIED_PRIMARY`, `2` `REVISED_FIX`, `4` `UNVERIFIED_DROP`).
2. `compass/verified_additions.bib` -- Clean verified BibTeX bundle (2 drop-in fixes + 21 verified precedent entries).
3. `compass/literature_positioning.md` -- SwarmWorld & RELIC Boundary Matrix with explicit priority concessions and OpenERiDU's exact 6-point unique contribution.
4. `compass/kaggle_fund_draft.md` -- Submission-ready Kaggle $5M Benchmark Fund application draft (tiered `short_60d` + `full` tracks, `passive_null` + `StewardCastle` controls, itemized `$150k` + `500M` token budget).
5. `compass/harbor_adapter_spec.md` -- Concrete `openeridu-task/` Harbor adapter spec (`task.toml`, read-only `Dockerfile`, offline `verify_run.py` interface, JSON score schema).
6. `compass/private_world_protocol.md` -- Anti-contamination protocol (salted rule tables, randomized horizons `T ~ U[70, 130]` eliminating `day < 99`, isomorphic Industrial Supply-Chain / Logistics second skin, seasonal rotation).
7. `compass/revised_paper_blueprint.md` -- Restructured NeurIPS/ICLR Datasets & Benchmarks outline (cuts "The Two Sunrises", demotes `sol-policyonly-n5-01` to `n=1` pilot, integrates all 6 figures with explicit `[PENDING]` slots for final falsification outcomes).
8. `figures/fig1.png` (300 DPI) & `figures/fig1.pdf` (vector PDF) -- Publication-grade Act I + Act II protocol diagram, visually inspected via `read_file` with zero overlap and zero clipping.
9. Helper scripts: `compass/build_bib_audit.py` and `compass/make_fig1.py`.
