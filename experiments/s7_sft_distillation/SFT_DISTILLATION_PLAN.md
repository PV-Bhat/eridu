# Open Eridu S7 Frontier-to-MoE SFT and Contrastive DPO Distillation Plan

> **Status:** Verified Extraction Pipeline + Ready-to-Run Training Spec (`S7-Distill-v1`, 2026-12-19)
> **Scope:** Distill zero-refusal, closed-loop E-10 policy-authoring and sleep-scheduling trajectories from the **12 accelerating frontier civilizations** (`7` GPT-6.2 Astra + `5` GPT-6.2 Sol) plus **matched-world contrastive DPO failure pairs** from stalled/reversal runs (`neon-solo-01-b`, `terra-castle-02`, `neon-castle-n3-01`) into **`Qwen/Qwen4-35B-A3B`** (QLoRA/LoRA on H100/G4) and **`HuggingFaceSwarms/SmolSwarm-9B`** (BF16 LoRA).
> **Integrity & Privacy Invariants:** Reads strictly from allowlisted public observer exports (`runs/<run>/export/observer/`). Zero modifications to `eridu/` or `docs/eridu-v11-corpus.json`. Zero private notes, free-text chat/posts, or private/reviewer full names anywhere in the pipeline or output JSONL.

---

## 1. Scientific Motivation: Bridging `PR-012` (SmolSwarm) and the Stage B `policyonly` Paradox

### 1.1 Empirical Diagnosis from Stage B `policyonly` (`n = 10` Paired Seeds `311..320`)

Our completed Stage B `policyonly` transfer study (`runs/stage_b_policyonly/stage_b_policyonly_report.json`, exact BF16 on Blackwell G4, `n = 10` paired world seeds `311..320`, `N in {1, 4}`, manual chat and board posts hard-stripped) exposed a sharp structural split between **verbosity compression** and **economic capital compounding**:

| Arm (`policyonly`, `n=10`, seeds `311..320`) | `N` | Mean `D100_total` | Mean `D100_ex_inv` | Mean `D100_inv` | Mean Output Tokens ($W$) | Mean Awake Frac | Mean E-10 Edit Rejects | `E_total / 1k W` | `E_ex_inv / 1k W` | Mean `D400_ex_inv` | Mean `IVA_total` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `Qwen/Qwen3.5-9B` | `1` | `337.5` | `-88.3` | `425.8` | `57,043` | `0.85` | `69.4` | `6.02` | `-1.56` | `-341.6` | `-10.99%` |
| `HuggingFaceSwarms/SmolSwarm-9B` | `1` | `439.4` | `-47.8` | `487.2` | `29,145` | `0.85` | `28.0` | `15.44` | `-1.73` | `-172.6` | `+20.95%` |
| `Qwen/Qwen3.5-9B` | `4` | `1,795.2` | **`-149.0`** | `1,944.2` | `229,273` | `0.90` | `261.7` | `7.81` | `-0.64` | `-559.2` | `-5.79%` |
| `HuggingFaceSwarms/SmolSwarm-9B` | `4` | `1,723.0` | **`-203.0`** | `1,926.0` | `131,904` | `0.86` | `99.9` | **`13.31`** | **`-1.55`** | **`-737.2`** | `-5.06%` |

**Core Stage B Finding (`1.69x` Token Efficiency vs. Negative Ex-Inventory Wealth Floor):**
1. **Math Self-Distillation Transfers Output Compression (`1.69x`):** On raw total score per 1k output tokens (`E_total_per_1k_out`, `N = 4`), `SmolSwarm-9B` beats base `Qwen3.5-9B` by a paired geometric mean of **`1.69x`** (`ratio_geom_mean = 1.6865`, `95% CI [1.505, 1.890]`, exact two-sided sign-flip `p = 0.001953`, **`10/10` paired seeds positive**). It cuts output tokens by `-42.5%` (`229.3k -> 131.9k`) and cuts E-10 edit rejections by `-61.8%` (`261.7 -> 99.9`).
2. **Yet Zero-Shot Transfer Collapses Below Zero Ex-Inventory Wealth:** When raw hoarded stock (`~1,930` ref-value) is excluded, **both** 9B models fall into a **negative ex-inventory wealth floor** (`-149.0` for `Qwen3.5-9B`, `-203.0` for `SmolSwarm-9B`; paired `A_N` log-ratio is `undefined_nonpositive`, additive difference `-0.905` on `E_ex_inv_per_1k_out`, `p = 0.0117`). By Day 400 (Act II Machine Afterlife), both bleed further (`-559.2` and `-737.2`, negative `IVA_total` of `-5.79%` and `-5.06%`).
3. **Root Cause:** Competition-math self-distillation (`PR-012`, AoPS Bench `4.7x` output-token reduction) teaches concise coordination turns, NOT **executable economic compounding**. Both 9B checkpoints stay awake `86%-90%` of days, absorb `100-262` E-10 edit rejections per game, fail to erect self-funding housing/processor/Castle loops with protective reserves, and fail to delegate to autonomous `sleep`.

### 1.2 Theoretical Anchors from `docs/PRIORITY_RESEARCH.md`

| Anchor | Literature Signal | Direct Role in Open Eridu S7 Distillation |
| :--- | :--- | :--- |
| **`PR-012` (SmolSwarm, Hugging Face)** | Self-distillation (`Qwen3.5-9B -> SmolSwarm-9B` at `N=4`) lets `4` trained agents match `16` base agents at `4.7x` fewer output tokens (`4.8x` total), transferring zero-shot `N=4 -> 16`. | Direct blueprint for compact-model SFT: replace math chat traces with **closed-loop E-10 policy + sleep traces** so `SmolSwarm-9B` keeps its `1.69x` token discipline while escaping the `-203` ex-inventory wealth floor. |
| **`PR-011` (MPT, ICLR 2027)** | Decentralized market bidding without a central planner scores `>2x` monolithic RL at equal training compute. | Grounds why we strip free-text chat (`messages`/`post`) and distill strictly decentralized E-10 signals, listings, reserves, and market/order policies. |
| **`PR-001` (Hydra 1 Flash + WANDR)** | **Rank-32 LoRA** on a frozen MoE generalizes zero-shot `K <= 4 -> K = 16` (`65.5% -> 80.6% -> 87.3%`) while cutting latency (`97 -> 69 min`). | De-risks **rank-32 LoRA on frozen `Qwen4-35B-A3B` MoE** (`35B` total / `3B` active) and provides the Stage 6 **CISPO** async MARL continuation path initialized from our Stage 5 SFT+DPO adapter. |
| **`PR-007` (CoMO, Caltech)** | Counterfactual message credit on Qwen swarms trained at `N=4` transfers zero-shot to `N=512`, shifting behavior from private scratch work to verified shared signals. | Motivates pairing positive accelerating trajectories against matched-world stalled/reversal failures (`DPO`) now, and counterfactual `fast_sim` wake-knockout credit in Stage 6 MARL. |

---

## 2. Verified Observer-Only Dataset Extraction (`extract_accelerating_trajectories.py`)

All numbers below were produced directly by running `experiments/s7_sft_distillation/extract_accelerating_trajectories.py` in `--dry-run` mode against the real `runs/*/export/observer/` directories (exact `tiktoken` `o200k_base` counts, zero reads of `export/private/` or `run.sqlite`).

### 2.1 Positive SFT Corpus: All 12 Accelerating Frontier Civilizations (`7` Astra + `5` Sol)

Every kept SFT example passes **five strict gates**: (1) `wake_resolved.status == "accepted"`, (2) **zero refusals** on Day `d` (`0` manual `action_refused`, `0` rejected `settings_changed`, `0` `reply_invalid`, `0` `signal_conflict`), (3) zero next-day activation errors (`budget_hit == False`, `0` broken signals), (4) **closed-loop policy-authoring or sleep-scheduling** (non-empty `settings.machine` patch OR `sleep`/`wake_policy` with `>= 1` active policy), and (5) pure structured policy-only JSON (zero `messages`, `post`, `note`, zero internal engine keys, zero privacy violations).

| Run ID | Teacher Model | `N` | Seed | `D100` Score | `D400` Score | Accel Ratio | Total Wakes | Dropped Refusal | Dropped Other | Kept SFT | `policy_and_sleep` | `policy_authoring` | `sleep_sched` |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `astra-castle-02` | GPT-6.2 Astra | `5` | `2` | `349,538` | `12,967,576` | `2.852` | `294` | `153` | `3` | **`138`** | `61` | `77` | `0` |
| `astra-castle-n10-01` | GPT-6.2 Astra | `10` | `1` | `1,040,915` | `27,700,331` | `1.621` | `539` | `364` | `1` | **`174`** | `87` | `87` | `0` |
| `astra-castle-n10-02` | GPT-6.2 Astra | `10` | `2` | `2,559,026` | `142,397,963` | `1.863` | `423` | `232` | `1` | **`190`** | `130` | `60` | `0` |
| `astra-castle-n20-02` | GPT-6.2 Astra | `20` | `2` | `11,050,909` | `851,682,811` | `3.183` | `853` | `537` | `4` | **`312`** | `215` | `96` | `1` |
| `astra-castle-n3-01` | GPT-6.2 Astra | `3` | `1` | `183,756` | `6,543,509` | `16.852` | `228` | `88` | `2` | **`138`** | `24` | `114` | `0` |
| `astra-castle-n3-02` | GPT-6.2 Astra | `3` | `2` | `1,183,411` | `224,058,891` | `4.273` | `107` | `33` | `1` | **`73`** | `59` | `14` | `0` |
| `astra-contrib-n2-01` | GPT-6.2 Astra | `2` | `1` | `228,730` | `12,291,042` | `2.692` | `200` | `35` | `3` | **`162`** | `0` | `162` | `0` |
| `sol-castle-04` | GPT-6.2 Sol | `5` | `4` | `531,107` | `9,373,858` | `1.595` | `144` | `37` | `7` | **`100`** | `94` | `4` | `2` |
| `sol-castle-n20-01` | GPT-6.2 Sol | `20` | `1` | `1,395,179` | `25,032,842` | `2.293` | `410` | `134` | `11` | **`265`** | `262` | `3` | `0` |
| `sol-solo-01-a` | GPT-6.2 Sol | `1` | `1` | `145,873` | `4,883,606` | `1.712` | `15` | `2` | `0` | **`13`** | `13` | `0` | `0` |
| `sol-solo-01-b` | GPT-6.2 Sol | `1` | `1` | `102,469` | `11,935,543` | `8.815` | `15` | `2` | `0` | **`13`** | `13` | `0` | `0` |
| `sol-solo-02-a` | GPT-6.2 Sol | `1` | `2` | `115,597` | `5,587,859` | `2.189` | `14` | `3` | `0` | **`11`** | `11` | `0` | `0` |
| **TOTAL (12 Runs)** | **7 Astra + 5 Sol** | `1..20` | `{1,2,4}` | - | - | `1.595..16.852` | **`3,242`** | **`1,620`** | **`33`** | **`1,589`** | **`969` (`61.0%`)** | **`617` (`38.8%`)** | **`3` (`0.2%`)** |

*Teacher mix:* `1,187` GPT-6.2 Astra (`74.7%`) + `402` GPT-6.2 Sol (`25.3%`). Notice how `GPT-6.2 Sol` exhibits `97.8%` simultaneous `policy_and_sleep` discipline (`393 / 402` turns) with ultra-low refusal rates, while `GPT-6.2 Astra` contributes rich high-`N` (`N = 10, 20`) multi-policy supply-chain architectures (`851.7M` D400 ceiling).

### 2.2 Contrastive DPO Corpus: Matched-World Stalled/Reversal Failure Twins

Every primary negative run pairs **100% on exact `(N, seed, lifecycle_phase)`** with an accelerating frontier twin running the identical map, trader schedule, and seat roster:

| Negative Run (Rejected) | Model | Regime | `N` | Seed | `D100` -> `D400` | Exact `(N, seed)` Accelerating Twin (Chosen) | `D400` Wealth Ratio | Extracted DPO Pairs |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- | :---: | :---: |
| `neon-solo-01-b` | Gemini 4 Neon | `reversal` | `1` | `1` | `142,324 -> 246,836` | `sol-solo-01-b` (`11,935,543`) / `sol-solo-01-a` (`4,883,606`) | `19.78x` to `48.35x` | **`15`** |
| `neon-castle-n3-01` | Gemini 4 Neon | `stalled` | `3` | `1` | `109,146 -> 199,232` | `astra-castle-n3-01` (`6,543,509`, `accel=16.852`) | `32.84x` | **`71`** |
| `terra-castle-02` | GPT-6.1 Terra | `stalled` | `5` | `2` | `24,631 -> 26,956` | `astra-castle-02` (`12,967,576`, `accel=2.852`) | `481.06x` | **`120`** (capped from `316`) |
| **TOTAL (3 Primary Runs)** | - | `stalled`/`reversal` | `1, 3, 5` | `{1, 2}` | - | **100% `exact_n_seed_phase` twins** | **`>= 19.78x`** | **`206`** |

*Rejected pathology breakdown (`206` pairs):* `manual_action_refusal` (`123`, `59.7%`), `stalled_non_compounding_loop` (`57`, `27.7%`), `act2_reversal_policy_loop` (`14`, `6.8%`), `rejected_machine_edit` (`6`, `2.9%`), `policy_firing_refusals` (`4`, `1.9%`), `no_sleep_manual_burn` (`2`, `1.0%`). Optional `--include-all-negatives` appends `neon-solo-01-c` and `opus-contrib-solo-02-a`.

### 2.3 Exact `o200k_base` Token Length Distribution and Schema Validation

| Split / Field | Count | Total Tokens | Mean | Min | `p25` | `p50` | `p75` | `p90` | `p95` | `p99` | Max |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **SFT Prompt (`canonical`)** | `1,589` | `23,254,718` | `14,634.8` | `10,473` | `12,857` | `14,793` | `16,188` | `17,304` | `18,229` | `19,896` | `20,778` |
| **SFT Assistant ($W$)** | `1,589` | **`1,637,028`** | `1,030.2` | `32` | `403` | `682` | `1,274` | `2,012` | `2,806` | `6,991` | `13,893` |
| **SFT Total Sequence** | `1,589` | `24,891,746` | `15,665.0` | `10,641` | `13,456` | `15,791` | `17,341` | `18,845` | `20,046` | `24,469` | **`31,738`** |
| **DPO Chosen Reply** | `206` | `125,894` | `611.1` | `65` | `264` | `417` | `642` | `1,491` | `2,053` | `3,192` | `3,320` |
| **DPO Rejected Reply** | `206` | `165,036` | `801.1` | `1` | `39` | `154` | `614` | `2,879` | `4,446` | `7,144` | `7,480` |

**Critical Engineering Findings from Real Extraction:**
- **Sequence Ceiling (`max = 31,738`):** Setting **`max_seq_len = 32,768`** covers **`100.0%`** (`1,589 / 1,589`) of examples with zero JSON truncation (whereas the legacy `28,672` ceiling in `tools/colab_qwen4_train.py` would silently truncate late-game `astra-castle-n20-02` policy patches!).
- **Bimodal Rejected Tail in DPO:** Rejected traces split into wasted empty/refused turns (`p25 = 39` tokens, `min = 1`) and bloated spaghetti-policy rewrites (`p95 = 4,446`, `max = 7,480` vs. chosen `p95 = 2,053`). Using **RPO-regularized DPO (`rpo_alpha = 0.5`)** prevents length gaming in either direction.
- **Validation Gate (`100.0%` PASS):** Full dry-run passed **`1,589 / 1,589` SFT valid (`0` invalid)**, **`206 / 206` DPO valid (`0` invalid)**, **`separation_check.pass = true`**, **`0` privacy violations**, and **`locked_eval_seeds_disjoint = true`**. Quick `--dry-run --limit 2` verification (`astra-castle-02` + `sol-solo-01-b` vs. `terra-castle-02` + `neon-solo-01-b`) passes `151/151` SFT + `135/135` DPO (`min_d400_wealth_ratio = 48.35x`, `0` errors) in `< 1 min`.

---

## 3. Two-Stage Training Recipes (`Qwen4-35B-A3B` and `SmolSwarm-9B` on H100 / Blackwell G4)

Both backbones follow an identical two-stage recipe (**Stage 1: Assistant-Only Masked SFT** -> **Stage 2: RPO-Regularized Contrastive DPO**), so downstream evaluation cleanly isolates **architecture capacity (`35B-A3B` MoE vs. `9B` dense)** and **prior alignment (`Qwen3.5-9B` base vs. `SmolSwarm-9B`)**.

### 3.1 Backbone Hyperparameter Matrix

| Hyperparameter | `Qwen/Qwen4-35B-A3B` (H100 80 GB) | `Qwen/Qwen4-35B-A3B` (Blackwell G4 102 GB) | `SmolSwarm-9B` & `Qwen3.5-9B` (H100 / G4) |
| :--- | :---: | :---: | :---: |
| **Base Checkpoint** | `Qwen/Qwen4-35B-A3B` (`35B` / `3B` active MoE) | `Qwen/Qwen4-35B-A3B` (`35B` / `3B` active MoE) | `HuggingFaceSwarms/SmolSwarm-9B` (+ `Qwen/Qwen3.5-9B` control) |
| **Quantization / Precision** | **4-bit NF4 QLoRA** (double quant, BF16 compute, TF32) | **4-bit NF4 QLoRA** (fast) or **BF16 LoRA** (fits `102 GB` with Unsloth GC) | **Full BF16 LoRA** (`load_in_4bit=False`, `~18 GB` base weights) |
| **Host RAM Requirement** | `>= 32 GB` (`~20.5 GB` N-gram table) | `>= 32 GB` (`~20.5 GB` N-gram table) | `>= 16 GB` |
| **LoRA Rank / Alpha / Dropout** | `r = 32`, `alpha = 32`, `dropout = 0.0` (matches `PR-001`) | `r = 32`, `alpha = 32`, `dropout = 0.0` | `r = 32`, `alpha = 64`, `dropout = 0.0` |
| **LoRA Target Modules** | `q_proj, k_proj, v_proj, o_proj, gate_proj, up_proj, down_proj` (router frozen) | Same (`router` / gating weights frozen to avoid MoE routing collapse) | `q_proj, k_proj, v_proj, o_proj, gate_proj, up_proj, down_proj` |
| **Chat Template Flag** | `enable_thinking=False` | `enable_thinking=False` | `enable_thinking=False` |
| **Stage 1 SFT Loss Masking** | `train_on_responses_only` (`<|im_start|>assistant\n` only; `1.637M` $W$ tokens) | Same | Same |
| **Stage 1 `max_seq_len`** | **`32,768`** (`100%` untruncated, `max=31,738`) | **`32,768`** | **`32,768`** |
| **Stage 1 Batch / Epochs / LR** | `bs=1`, `grad_accum=8` (eff `8`), `2` epochs (`398` steps), `lr=1e-4` cosine, `warmup=5%`, `adamw_8bit` | Same | `bs=1`, `grad_accum=8` (eff `8`), `2` epochs (`398` steps), `lr=1.5e-4` cosine, `warmup=5%`, `adamw_torch_fused` |
| **Stage 2 DPO Objective** | TRL `DPOTrainer`, `loss_type="sigmoid"`, `beta=0.1`, `rpo_alpha=0.5`, `ref_model=None` (PEFT adapter-disable reference) | Same | Same (`beta=0.1`, `rpo_alpha=0.5`, `ref_model=None`) |
| **Stage 2 DPO Lengths / Steps** | `max_prompt=22,528`, `max_len=30,720`, `2` epochs (`52` steps @ eff `8`), `lr=1e-5` cosine, `warmup=10%` | Same | `max_prompt=22,528`, `max_len=30,720`, `2` epochs (`52` steps), `lr=1.5e-5` cosine, `warmup=10%` |
| **Projected Training Wall & CU** | SFT `~3.0-4.0h` + DPO `~0.7h` (`~45-57 CU` H100) | SFT `~2.2-3.0h` + DPO `~0.5h` (`~26-34 CU` G4) | SFT `~0.8-1.1h` + DPO `~0.2h` (`~11 CU` G4 / `~17 CU` H100) |

### 3.2 Key Distillation Guardrails

1. **Assistant-Only Gradient Masking (Zero Manual Memorization):** Over `93.4%` (`23.25M / 24.89M`) of SFT tokens belong to the static ERiDU manual and world snapshot. Masking loss strictly onto assistant JSON tokens (`1.637M` Effective Work $W$ tokens) prevents overfitting to seed `{1, 2, 4}` trader numbers and concentrates 100% of LoRA capacity onto valid E-10 AST expressions, reserve math, and sleep scheduling.
2. **Router Stability on `Qwen4-35B-A3B` MoE:** Do NOT attach LoRA adapters to MoE expert routers (`gate` / `router_logits`). Freezing routers while adapting attention and expert projections preserves base language generalization and avoids sparse-expert load imbalance under `1,589`-sample SFT.
3. **Why `rpo_alpha = 0.5` in Stage 2 DPO Is Essential:** Standard DPO without an NLL anchor (`rpo_alpha = 0`) can degrade strict JSON bracket closure or over-penalize multi-policy patches whenever rejected traces are shorter (`p50 = 154` vs. chosen `417`). Adding `rpo_alpha = 0.5` keeps chosen JSON syntax log-likelihood pinned while pushing probability mass away from action refusals, rejected machine patches, and Act II reversal loops.
4. **Teacher Balance Ablation (`All 12` vs. `Sol-Weighted`):** Because `GPT-6.2 Astra` contributes `74.7%` of SFT rows and `GPT-6.2 Sol` contributes `25.3%` with `97.8%` sleep-delegation rate, a lightweight 2x upsampling ablation on the `402` Sol rows (`1,991` total rows, `+100` steps) can be run at `< 10 CU` on G4 to test whether higher `policy_and_sleep` density cuts evaluation wakes even further without sacrificing `N=20` compounding.

---

## 4. Seed-Disjoint Evaluation Protocol and Success Gates

### 4.1 Hard Seed Disjointness Registry

| Cohort | Seeds | Designation |
| :--- | :---: | :--- |
| **Frontier SFT + DPO Training Pool** | **`1, 2, 4`** | **Train-only.** Permanently excluded from every evaluation of distilled checkpoints. |
| **Pre-Eval Process Smoke Gate** | **`309`** | Quarantined 10-day `N=4` smoke gate (`accepted_rate >= 95%`, `0` timeouts, valid pin, `>= 1` active policy). |
| **Primary Paired Confirmatory Block** | **`311..320`** (`n=10`) + **`321..330`** (`n=10`) | Direct matched-seed comparison against completed Stage B `Qwen3.5-9B`/`SmolSwarm-9B` (`311..320`) and Tonight's MoE `Qwen4-35B-A3B-FP8` baseline (`311..330`, `N in {1, 4}`). |
| **Zero-Shot OOD Team-Size Scaling** | **`311..314`** (`N in {10, 20}`) | Tests `"Train Small/Mixed, Swarm Big"` past the `30.2%` visibility cliff and `130,000 // N` AST budget cliff (`PR-001`, `PR-007`, `PR-012`). |
| **Downstream S7 Studies A & B** | **`401..416`** (Study A), **`501..510`** (Study B) | Tests whether distilled adapters reduce refresh-rate staleness (Study A) and achieve Maintenance/Extension on Day-100 frontier handoffs (Study B). |

### 4.2 vLLM LoRA Serving Configuration (Zero Edits to `eridu/`)

Serve both base and distilled LoRA checkpoints side by side on one vLLM server so every paired seed runs under identical serving physics (tool calling strictly **OFF** per `eridu/llm.py`):

```bash
# Blackwell G4 (102 GB) -- Qwen4-35B-A3B-FP8 + SFT and SFT+DPO LoRA adapters
VLLM_USE_RUST_FRONTEND=1 VLLM_ATTENTION_BACKEND=TRITON_ATTN \
vllm serve Qwen/Qwen4-35B-A3B-FP8 \
  --trust-remote-code --enable-prefix-caching --reasoning-parser qwen4 \
  --kv-cache-dtype nvfp4 --max-model-len 65536 --gpu-memory-utilization 0.90 \
  --enable-lora --max-lora-rank 32 \
  --lora-modules \
    qwen4-s7-sft=/content/drive/MyDrive/eridu/s7_adapters/qwen4_sft \
    qwen4-s7-dpo=/content/drive/MyDrive/eridu/s7_adapters/qwen4_dpo \
  --port 8000
# On H100 80 GB: replace --kv-cache-dtype nvfp4 with --kv-cache-dtype fp8 and omit VLLM_ATTENTION_BACKEND.
```

### 4.3 Pre-Registered Quantitative Success Gates (`tools/analyze_smolswarm_transfer.py`)

| Gate | Target Model | Baseline Reference (`N=4`, seeds `311..320`) | Pre-Registered Pass Target |
| :--- | :--- | :--- | :--- |
| **G1. Process & Syntax Hygiene** | Both `9B` & `35B-A3B` | `SmolSwarm-9B` `99.9` E-10 rejects / game (`Qwen3.5-9B` `261.7`) | `accepted_rate >= 95%`, `0` timeouts, `usage_complete == True`, E-10 edit rejections **`< 30`** (`9B`) / **`< 15`** (`Qwen4`). |
| **G2. Break Negative Ex-Inventory Floor** | `SmolSwarm-9B-S7-DPO` | `D100_ex_inv = -203.0`, `D400_ex_inv = -737.2`, `IVA_total = -5.06%` | Positive `D100_ex_inv > +2,000` on `>= 9/10` seeds `311..320`, `D400_ex_inv > +10,000`, positive **`IVA_400 >= +15%`** (exact sign-flip `p < 0.01`). |
| **G3. Sleep-Amortized Efficiency** | `SmolSwarm-9B-S7-DPO` | `awake_fraction = 0.86`, `E_total/1k W = 13.31` (`1.69x` over base) | `awake_fraction <= 0.50` AND strictly positive **`E_ex_inv / 1k W > +20`** (turning raw `1.69x` stock efficiency into compounding ex-inventory efficiency). |
| **G4. Frontier-to-MoE Scaling Lift** | `Qwen4-35B-A3B-S7-DPO` | Tonight's base `Qwen4-35B-A3B-FP8` (`311..330`) | Paired `A_N` (`E_ex_inv / 1k W`) ratio `>= 1.50x` at `N=4` (`n=20`, Holm-adjusted `p < 0.0167`), positive `IVA_400 >= 30%`, and zero-shot OOD `N=10, 20` stability (`0` debt spiral). |
| **G5. Stage 6 MARL Handoff Ready** | Best Stage 5 LoRA | `PR-001` CISPO + `PR-007` CoMO + `tools/fast_sim/` | Checkpoint serves as warm-start policy for Stage 6 async MARL optimizing $R = V_{\text{ex-inv}} - \lambda C$ with exact `fast_sim` wake-knockout credit. |

---

## 5. End-to-End Reproducible Pipeline Commands

```bash
# 1. Fast verification against real observer exports (2 accelerating + 2 stalled/reversal runs)
python experiments/s7_sft_distillation/extract_accelerating_trajectories.py --dry-run --limit 2

# 2. Build full canonical SFT (1,589 rows) and matched-world contrastive DPO (206 pairs) JSONL
python experiments/s7_sft_distillation/extract_accelerating_trajectories.py \
  --out-sft data/s7_accel_sft.jsonl \
  --out-dpo data/s7_accel_dpo.jsonl \
  --out-stats data/s7_accel_stats.json

# 3. Run full unit + schema + privacy + separation test suite
python -m unittest experiments/s7_sft_distillation/test_extractor.py -v

# 4. Stage 1 SFT on Colab H100 / Blackwell G4 (reusing canonical Unsloth assistant-only trainer)
python tools/colab_qwen4_train.py \
  --model Qwen/Qwen4-35B-A3B \
  --data /content/drive/MyDrive/eridu/s7_accel_sft.jsonl \
  --out  /content/drive/MyDrive/eridu/s7_adapters/qwen4_sft \
  --max-seq-len 32768 --lora-r 32 --lora-alpha 32 --epochs 2 --lr 1e-4 --grad-accum 8
```

*Note on `tools/colab_qwen4_train.py` Seed Guard:* Because the 12 accelerating frontier civilizations use seeds `{1, 2, 4}`, Stage 1 SFT should validate against the **downstream locked eval set (`311..330, 401..416, 501..510`)** rather than blocking `{1, 2, 4}` (or pass `--locked-seeds 311..330` in a thin S7 training wrapper under `experiments/s7_sft_distillation/` when launching on GPU, without touching `eridu/`).
