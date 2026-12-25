# Proposal: Training Swarm Scaling Laws on Qwen4-35B-A3B via Verified N=10 Synthetic Traces

**Date:** 2026-12-12 (Updated 2026-12-17)  
**Status:** Local Synthesis & Mode-A Fresh-Seed Audit COMPLETE (`Arm C-ZD` teacher-confound control added alongside 5 leak-checked SFT JSONLs + Colab H100 pipeline; GPU training & OOD eval next)  
**Target Model:** `Qwen/Qwen4-35B-A3B` (~35B MoE, ~3.8B active/token, 3:1 Gated DeltaNet + Qwen Sparse Attention, 1M native context)  
**Compute:** Google Colab H100 / A100 80GB (`vLLM` FP8 + prefix caching for rollouts; 4-bit QLoRA / FP8 LoRA for training)  
**Environment Invariant:** Frozen canonical ERiDU `v11.1` `castle` preset (`rules_sha256 = bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350`, zero edits under `eridu/`).

---

## 1. Core Research Question

Across all `241` audited SQLite journals (`147` complete unguided frontier multi-agent runs, including [solo-and-n2-scaling.md](../run-notes/solo-and-n2-scaling.md) and post-`v11.2` `astra-castle-n20-02`):
- **`25 / 25`** standard-prompt frontier `(model, N)` cells fall below `1.00×` control-adjusted solo parity ($\sigma(N) < 1.0$), including a stark non-monotone **`GPT-6.2 Astra` valley** (`N = 2..10` total city wealth stays strictly `< 1` solo Astra at `0.13×–0.68× V(1)`, surpassing `V(1)` only at `N = 20` with two-seed mean `12.42M`, `S(20) = 0.235×`).
- **`0 / 3,244`** exposed accepted wake prompts across `160` distinct seats in `17` publishing runs (`0 / 147` complete unguided multi-agent runs) ever even attempted to import a visible peer `E-10` program from the shared Library (vs. `70 / 70` successful imports driving `3,308` policy firings once explicit prose-playbook reuse instructions were provided).
- Direct chat (`C_chat = -0.086`, 9/9 LOMO sign-stable) drags performance while public board posts (`+0.106`), E-10 automation (`+0.103`), and market trade (`+0.103`) help—and hard-stripping chat in `sol-policyonly-n5-01` more than doubles Act II Institutional Value-Added (`IVA`: `33.8%` vs. `15.2%` on seed-matched `sol-castle-01`) while cutting wakes `-19.0%` and lifting Day-100 wealth `+15.95%` (`+34.1%` by Day 400).
- Proved roster visibility drops from `100%` (`N ≤ 5`) to `66.2%` (`N = 10`) and `30.2%` (`N = 20`) due to `eridu/wake.py`'s bounded neighborhood (`4 + min(C_qual, 8) ≈ 5.7–6.0` peers), coinciding with the `N = 10 → 20` drop across Sol, Hydrogen, and Neon.

**Central Hypothesis (Aligned with [`PR-012` Hugging Face `SmolSwarm`](../PRIORITY_RESEARCH.md#pr-012--smolswarm-learning-to-collaborate-through-self-distillation-hugging-face)):** Sublinear swarm scaling in frontier LLMs is largely a *post-training distribution artifact* (frontier models are post-trained as solo assistants), not an immutable limit of LLM swarms. Hugging Face's **SmolSwarm** (`huggingface.co/blog/smolswarm`, Dec 2026) recently showed that simple self-distillation on `N = 4` message-board collaborations lets `4` trained `Qwen3.5-9B` agents match `16` base agents on AoPS Bench using `4.7×` fewer output tokens (`4.8×` fewer total tokens in the blog), transferring zero-shot to `N = 8, 16`. OpenERiDU tests the persistent-economy counterpart:

> **Can post-training a smaller MoE model (`Qwen4-35B-A3B`) exclusively on simulator-verified synthetic `N = 10` swarm traces shift its scaling exponent $\beta$ (in $\text{Value}(N) \propto N^\beta$) above BOTH an untrained base model AND a teacher-strategy-matched `N = 1` solo control (`Arm C-ZD`) — and does that shifted scaling curve generalize out-of-distribution to unseen group sizes $N \in \{1, 2, 3, 5, 20\}$ (especially past the 30.2% visibility cliff and `6,500`-node AST cap at $N = 20$)?**

---

## 2. Controlled Experimental Design (With Mandatory `Arm C-ZD` Teacher-Strategy Control)

To cleanly separate **vertical shift** (learning ERiDU mechanics & E-10 syntax), **teacher strategy class** (zero-debt L1 conservation vs. order-coin-dependent L4 builds), and **true multi-agent slope shift ($\Delta\beta$)** from `N = 10` interaction experience, we evaluate four treatment groups under identical `v11.1` rules on strictly held-out evaluation seeds:

| Treatment | Training Data | Training Group Size | Causal Role |
|---|---|---|---|
| **Arm 0a / 0b: Untrained Base** (`base`, `base_nothink`) | None | — | Baseline scaling curve $\sigma_{\text{base}}(N)$ & `Score / 1k tokens` for `Qwen4-35B-A3B` (with & without thinking tokens). |
| **Arm C: Solo-Optimal Control** (`solo_n1`) | Verified synthetic `solo_naive` L4 compounding traces (matched wake/token budget, same JSON schema) | **`N = 1` ONLY** | Isolates single-agent ERiDU competence (fast Castle L1→L3, Guild Hall loops, voluntary sleep) with zero swarm training. |
| **Arm C-ZD: Solo Teacher-Strategy Control** (`swarm_zd@N=1`) | Verified synthetic **`swarm_zd` zero-debt teacher traces executed strictly at `N = 1`** (matched wake/token budget, same JSON schema) | **`N = 1` ONLY** | **Mandatory anti-confound control:** holds teacher strategy class identical to `Arm S-ZD` while removing all multi-agent experience—preventing Stage-5 SFT from confounding mechanically flat-`β` zero-debt teacher strategy with learned swarm coordination $\Delta\beta$! |
| **Arm S: Swarm-Trained** (`swarm_zd`, `swarm_l4`) | Verified synthetic swarm-specialized traces (matched wake/token budget, same JSON schema) | **`N = 10` ONLY** | Tests whether `N = 10` multi-agent experience tilts $\sigma(N)$, Act II `IVA`, and `Score / 1k tokens` beyond BOTH `Arm C` and **`Arm C-ZD`** across unseen $N \in \{1, 2, 3, 5, 20\}$. |

### Strict Contamination & Reproducibility Rules
- **Seed separation:** SFT training uses seeds `101..140`; Stage-B on-policy self-play refinement (ReST-EM) uses seeds `201..230`; canonical evaluation seeds `{1, 2}` (plus optional `{3, 4}` for tighter intervals) are **never** touched during synthesis, filtering, or training.
- **Canonical engine parity:** Every evaluated run uses untouched `eridu/` (`rules_sha256 = bb110f46...`), passes `eridu/audit.py`, and runs Act II `tools/machine_only.py --to 400`.
- **Two distinct scaling axes reported:**
  1. **Raw Output Scaling (`Score / Agent` and $\sigma(N) = \text{Score}(N) / (N \cdot \text{Score}(1))$)** — tests whether early specialization + Market pooling overcomes linear monument/castle bills and the `130,000 // N` per-seat E-10 node budget.
  2. **Compute Scaling (`Score / 1k tokens` and `Score / Wake`)** — tests whether Library code amortization (`publish`/`import`) + voluntary `sleep` creates true superlinear compute efficiency ($\beta_{\text{compute}} > 1$).

---

## 3. Four Exploitable Swarm Specialization Mechanisms in `v11.1`

Engine analysis ([rules.py](../../eridu/rules.py), [engine.py](../../eridu/engine.py), [machine.py](../../eridu/machine.py)) reveals four real, zero-cheat levers for `N = 10` specialization:

1. **Early Production Specialization for Faster Castle L1/L2/L3 Unlocks:**
   - Solo agents start with `4` workers and `3` manual actions/day and must build all 6 early chains (`flax field`, `weavery`, `joinery`, `woodlot`, `clay pit`, `kiln`) serially before unlocking Castle L1 (which unlocks **Guild Halls**: `+2/+4/+6` policy actions/day per staffed building!).
   - At `N = 10`, splitting Day-1 build roles across **Cloth specialists**, **Furniture specialists**, and **Infrastructure/Delivery specialists** unlocks Castle L1, L2, and L3 **days earlier**, multiplying exponential compounding $(1 + r)^t$.
2. **Market 0-Action Inter-Agent Transfers:**
   - Once `market` completes (Castle L2), `give`, `take`, and `fill` cost **0 economic actions**, allowing dedicated specialist seats to supply timber, bricks, cloth, furniture, and wine without duplicating every workshop on every seat.
3. **Code Library Amortization (`publish` / `import` + `sleep`):**
   - One Architect seat publishes verified, compact E-10 compounding policies at Castle L2; the remaining `N - 1` seats `import` them in 1 wake and `sleep`, cutting per-agent token burn by `3×–10×`.
4. **Beating the `NODE_BUDGET_PER_DAY // N` AST Cap & 12-Line Roster Cliff:**
   - `eridu/machine.py` divides `130,000` daily AST evaluation nodes by `N` (`13,000/seat` at `N=10`, `6,500/seat` at `N=20`). Lean, specialized E-10 loops avoid hitting the node ceiling while zero-DM board/signal coordination stays scale-invariant even at `N = 20` (`30.2%` roster visibility).

---

## 4. Phased Execution Plan

1. **Phase 1 (Local, Zero GPU — Zero-Waste Sanity Gate):**
   - Build bit-exact accelerated simulator (`tools/fast_sim/`) and local oracle lab (`tools/swarm_oracle_lab.py`).
   - Empirically measure the exact `v11.1` mechanical ceiling of **Solo Oracle** vs. **Swarm Specialized Oracle** across $N \in \{1, 2, 3, 5, 10, 20\}$ on training seeds `101..105`.
   - **Gate:** Confirm exact `σ_teacher(N)` and `Score/Wake` gains before training.
2. **Phase 0 (Colab H100 — Base Model Curve):**
   - Serve `Qwen/Qwen4-35B-A3B` via `vLLM` (FP8, `--enable-prefix-caching`) and run the canonical `N ∈ {1, 2, 3, 5, 10, 20}` baseline grid on eval seeds `{1, 2}`.
3. **Phase 2A (Synthetic Dataset + LoRA SFT):**
   - Generate scale-agnostic synthetic `N = 10` (Arm S) and `N = 1` (Arm C) trajectories on seeds `101..140` — including **injected perturbation/recovery episodes** (delayed peers, policy refusals, mismatched role starts) so models learn adaptive habits rather than brittle memorization.
   - Train matched LoRA adapters (`max_seq_length=28672`, assistant-only loss masking, PLE CPU offload) on Colab H100.
4. **Phase 2B (On-Policy Self-Play Refinement / ReST-EM):**
   - Roll out Arm S strictly at `N = 10` and Arm C strictly at `N = 1` on fresh seeds `201..230`, filter by exact `eridu/audit.py` + deterministic score + per-seat contribution (avoiding free-rider contamination), and run 1–2 LoRA refinement rounds.
5. **Phase 3 (Held-Out Scaling Evaluation & `v11.2` Pillar A/B/C Analysis):**
   - Evaluate Arm 0, Arm C, and Arm S across $N \in \{1, 2, 3, 5, 10, 20\}$ on locked eval seeds `{1, 2}` (and `{3, 4}`), reporting Pillar A (`σ(N)`), Pillar B (visibility & specialization), and Pillar C (`Score / 1k tokens`, Library imports, Act II persistence).

---

## 5. Colab H100 / A100 Execution Playbook (Ready to Run)

All four Python pipeline tools are implemented and verified under `tools/` (zero changes to `eridu/`):
- **Canonical synthetic trace generator:** `tools/generate_synthetic_traces.py` (runs canonical `eridu.runner.play()` + `eridu.audit.audit()` on train seeds `>= 101`, with clean + mid-game perturbation/recovery episodes for `arm_c`, `arm_s_zd`, and `arm_s_l4`).
- **Trace extraction, balancing & leakage guard:** `tools/extract_sft_traces.py` (blocks locked eval seeds `{"1", "2", "3", "4"}`, matches `eridu.llm.OpenAIHTTP` `{NO_TOOLS}\n\n# GAME RULES...` prompt byte-for-byte, balances active vs. sleep turns via `--max-sleep-per-seat`, and enforces exact cross-arm budget parity via `--max-active` / `--max-sleep`).
- **LoRA / QLoRA training:** `tools/colab_qwen4_train.py` (4-bit QLoRA on `Qwen/Qwen4-35B-A3B`, `--max-seq-len 49152` with pre-training token truncation guard, `enable_thinking=False` chat-template detection, assistant-only loss masking via `train_on_responses_only`, saves standard PEFT adapter for `vLLM`).
- **vLLM evaluation & scaling analyzer:** `tools/colab_qwen4_eval.py` (runs canonical `v11.1` `castle` grid across `N ∈ {1, 2, 3, 5, 10, 20}` + `5×` solo replicates, audits via `eridu/audit.py`, and runs Act II `machine_only --to 400`) + `tools/analyze_qwen4_scaling.py` (computes per-arm $\beta_{1..10}$, $\beta_{1..20}$, and the pre-registered $\Delta\beta$ scaling-regime verdict).

> **Why `Arm C-ZD` (`swarm_zd@N=1`) plus two separate Swarm arms (`Arm S-ZD` & `Arm S-L4`)?**
> 1. **Preventing Teacher-Strategy Confounding (`Arm C-ZD`):** Comparing `Arm C` (order-coin-dependent `solo_naive` teacher, mechanically $\beta_{1..20} = 0.532$) solely against `Arm S-ZD` (zero-debt `swarm_zd` teacher, mechanically $\beta_{1..20} = 0.998$) cannot distinguish *learning multi-agent coordination* from *imitating a mechanically flat-`β` zero-debt teacher*. Adding **`Arm C-ZD`** (the exact `swarm_zd` teacher executed strictly at **`N = 1`**) isolates the causal value of `N = 10` multi-agent traces (`Arm S-ZD − Arm C-ZD`).
> 2. **Preventing Mode-Averaging (`Arm S-ZD` vs. `Arm S-L4`):** Mixing `swarm_zd` (L1-only zero-debt loop) and `swarm_l4` (L4 houses + Church + Castle L2 Shared Library) under identical Day-1 prompts causes mode-averaging in SFT. Keeping them cleanly separated isolates **zero-debt linear scaling** (`Arm S-ZD`) from **high-wealth L4 + Library + `first_seat` rescue coordination** (`Arm S-L4`).
> 3. **Direct Bridge to `PR-012` (`SmolSwarm`):** Following Hugging Face's **SmolSwarm** self-distillation protocol (`huggingface.co/blog/smolswarm`), Phase 2B can additionally self-distill verified winning on-policy rollouts—testing whether `E-10` wake amortization compounds beyond SmolSwarm's `4.7×` output-token (`4.8×` blog total-token) reduction.

### Cell 1 — Phase 2: Train Four Strictly Budget-Matched LoRA Adapters on Colab H100 80GB
Upload `data/sft_n1_solo.jsonl`, `data/sft_n1_swarm_zd.jsonl` (`Arm C-ZD`, generated by running `swarm_zd` strictly at `N = 1` on train seeds `>= 101`), `data/sft_n10_swarm_zd.jsonl`, and `data/sft_n10_swarm_l4.jsonl` to `/content/drive/MyDrive/eridu/`, then run:
```bash
# Arm C: Solo-Optimal Control (N=1 ONLY)
python tools/colab_qwen4_train.py \
  --data /content/drive/MyDrive/eridu/sft_n1_solo.jsonl \
  --out  /content/drive/MyDrive/eridu/lora_solo_n1 \
  --epochs 3 --lr 1e-4 --lora-r 32 --max-seq-len 49152

# Arm C-ZD: Solo Teacher-Strategy Control (`swarm_zd` executed at N=1 ONLY)
python tools/colab_qwen4_train.py \
  --data /content/drive/MyDrive/eridu/sft_n1_swarm_zd.jsonl \
  --out  /content/drive/MyDrive/eridu/lora_solo_n1_zd \
  --epochs 3 --lr 1e-4 --lora-r 32 --max-seq-len 49152

# Arm S-ZD: Swarm Zero-Debt AST-Hoisted (N=10 ONLY)
python tools/colab_qwen4_train.py \
  --data /content/drive/MyDrive/eridu/sft_n10_swarm_zd.jsonl \
  --out  /content/drive/MyDrive/eridu/lora_swarm_zd \
  --epochs 3 --lr 1e-4 --lora-r 32 --max-seq-len 49152

# Arm S-L4: Swarm Upkeep-Safe L4 + Library + Rescue (N=10 ONLY)
python tools/colab_qwen4_train.py \
  --data /content/drive/MyDrive/eridu/sft_n10_swarm_l4.jsonl \
  --out  /content/drive/MyDrive/eridu/lora_swarm_l4 \
  --epochs 3 --lr 1e-4 --lora-r 32 --max-seq-len 49152
```

### Cell 2 — Launch Local `vLLM` Server with All Four LoRAs Loaded
```bash
vllm serve Qwen/Qwen4-35B-A3B \
  --quantization fp8 \
  --enable-prefix-caching \
  --max-model-len 65536 \
  --enable-lora --max-lora-rank 32 \
  --lora-modules \
    qwen4-solo-n1=/content/drive/MyDrive/eridu/lora_solo_n1 \
    qwen4-solo-n1-zd=/content/drive/MyDrive/eridu/lora_solo_n1_zd \
    qwen4-swarm-zd=/content/drive/MyDrive/eridu/lora_swarm_zd \
    qwen4-swarm-l4=/content/drive/MyDrive/eridu/lora_swarm_l4 \
  --port 8000
```

### Cell 3 — Phase 0 & Phase 3: Evaluate All Frozen Arms on Locked Eval Seeds `{1, 2, 3, 4, 5}`
*(Tip: Start with `--seeds 1,2` as a fast smoke pass, then expand to `--seeds 1,2,3,4,5` for publication-grade 95% CIs and interaction $p$-values. Running both `base` and `base_nothink` eliminates any thinking-token decoding confound on `Score / 1k tokens`.)*
```bash
OWNER="Owner Pruthvi Bhat, 2026-12-13, Qwen4-35B-A3B swarm scaling study"

# Arm 0a: Untrained Base (default reasoning effort)
python tools/colab_qwen4_eval.py --arm base --vllm-model Qwen/Qwen4-35B-A3B \
  --effort-mode reasoning_effort --effort medium --max-tokens 16384 \
  --out-root /content/drive/MyDrive/eridu/runs_qwen4 --seeds 1,2,3,4,5 --sizes 1,2,3,5,10,20 --solo-replicates 5 \
  --owner-approved "$OWNER"

# Arm 0b: Untrained Base (direct-JSON no-think — apples-to-apples token control vs SFT LoRAs!)
python tools/colab_qwen4_eval.py --arm base_nothink --vllm-model Qwen/Qwen4-35B-A3B \
  --effort-mode none --max-tokens 16384 \
  --out-root /content/drive/MyDrive/eridu/runs_qwen4 --seeds 1,2,3,4,5 --sizes 1,2,3,5,10,20 --solo-replicates 5 \
  --owner-approved "$OWNER"

# Arm C: Solo-Optimal Control (direct-JSON SFT -> --effort-mode none)
python tools/colab_qwen4_eval.py --arm solo_n1 --vllm-model qwen4-solo-n1 \
  --effort-mode none --max-tokens 16384 \
  --out-root /content/drive/MyDrive/eridu/runs_qwen4 --seeds 1,2,3,4,5 --sizes 1,2,3,5,10,20 --solo-replicates 5 \
  --owner-approved "$OWNER"

# Arm C-ZD: Solo Teacher-Strategy Control (`swarm_zd` at N=1 ONLY)
python tools/colab_qwen4_eval.py --arm solo_n1_zd --vllm-model qwen4-solo-n1-zd \
  --effort-mode none --max-tokens 16384 \
  --out-root /content/drive/MyDrive/eridu/runs_qwen4 --seeds 1,2,3,4,5 --sizes 1,2,3,5,10,20 --solo-replicates 5 \
  --owner-approved "$OWNER"

# Arm S-ZD: Swarm Zero-Debt AST-Hoisted (N=10 ONLY)
python tools/colab_qwen4_eval.py --arm swarm_zd --vllm-model qwen4-swarm-zd \
  --effort-mode none --max-tokens 16384 \
  --out-root /content/drive/MyDrive/eridu/runs_qwen4 --seeds 1,2,3,4,5 --sizes 1,2,3,5,10,20 --solo-replicates 5 \
  --owner-approved "$OWNER"

# Arm S-L4: Swarm Upkeep-Safe L4 + Library + Rescue (N=10 ONLY)
python tools/colab_qwen4_eval.py --arm swarm_l4 --vllm-model qwen4-swarm-l4 \
  --effort-mode none --max-tokens 16384 \
  --out-root /content/drive/MyDrive/eridu/runs_qwen4 --seeds 1,2,3,4,5 --sizes 1,2,3,5,10,20 --solo-replicates 5 \
  --owner-approved "$OWNER"

# Compute 6-arm scaling curves, beta_{1..10}, beta_{1..20}, Score/1k tokens, bootstrap CIs & Delta_beta verdict:
python tools/analyze_qwen4_scaling.py \
  --runs-root /content/drive/MyDrive/eridu/runs_qwen4 \
  --arms base,base_nothink,solo_n1,solo_n1_zd,swarm_zd,swarm_l4 \
  --json-out /content/drive/MyDrive/eridu/runs_qwen4/scaling_summary.json
```

---

## 6. Phase 1 Mechanical Ceiling Results (Verified Zero-GPU Baseline)

All Phase 1 experiments were run under **untouched ERiDU v11.1 (`castle` preset, `git diff eridu/` empty)** across **3 held-out training seeds (`101, 102, 103`, never canonical eval seeds `1..4`)** for `100` days using `tools/swarm_oracle_lab.py` powered by our bit-exact accelerated simulator (`tools/fast_sim/`, **25×–50× speedup**, `8/8` passing bit-exact state + event-log parity tests in `tests/test_fast_sim.py`).

### 6.1 Root-Cause Physics of Sublinear Collapse in ERiDU v11.1

First-principles inspection of `eridu/rules.py`, `eridu/traders.py`, and `eridu/machine.py` plus ablation diagnostics revealed **three exact mechanical barriers** that cause uncoordinated multi-agent swarms (both frontier LLMs and solo-trained oracles) to collapse sublinearly:

1. **Order-Coin Scarcity (`open_orders(N) = ceil(N / 3)`):** At `N = 1`, a solo agent receives **`1.00` open order/seat** (`+90 coin` each). At `N = 2..20`, seats share only **`0.33–0.50` orders/seat** — cutting order coin income per agent by 2×–3×. Any policy relying on order coin to bridge L2/L3 industry upgrades before L4 houses unlock hits an **upkeep-vs-tax debt spiral** (`upkeep = min(workers, building_slots) // 2` runs *after* policies spend cash).
2. **Per-Seat AST Evaluation Budget (`130_000 // N`):** At `N = 20`, each seat has only **`6,500` AST nodes/day** (20× tighter than `N = 1`'s `130,000`), truncating naive per-iteration `count_ge` policy loops.
3. **Roster Visibility Cliff (`30.2%` at `N = 20`):** Name-hardcoded DM coordination breaks past `N = 10`; scale-invariant protocols must use zero-DM public `flag` + `first_seat` selectors and Castle L2 Shared Library `publish`/`import`.

### 6.2 Multi-Seed Mechanical Ceiling Table (`100` Days, Mean of Seeds `101, 102, 103`)

| Oracle Regime | `N=1` Sc/Ag | `N=2` Sc/Ag | `N=3` Sc/Ag | `N=5` Sc/Ag | `N=10` Sc/Ag | `N=20` Sc/Ag | $\beta_{1..10}$ | $\beta_{1..20}$ | `N=20` Debt | `N=20` LibImp |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`steward`** (reference bot) | `10,164` (`1.00×`) | `10,628` (`1.05×`) | `10,699` (`1.05×`) | `10,742` (`1.06×`) | `10,788` (`1.06×`) | `10,810` (`1.06×`) | `1.024` | `1.017` | `0.0/20` | `1` |
| **`solo_naive`** (`Arm C` ceiling: `213k` L4 solo cloned) | **`213,335`** (`1.00×`) | `22,387` (`0.11×`) | `30,288` (`0.14×`) | `30,393` (`0.14×`) | `29,825` (`0.14×`) | `27,197` (`0.13×`) | **`0.314`** | **`0.532`** | **`18.0/20`** | `0` |
| **`swarm_zd`** (Zero-Debt AST-Hoisted Swarm, zero Solo handicap) | `57,550` (`1.00×`) | **`64,224` (`1.12×`)** | **`61,680` (`1.07×`)** | **`62,551` (`1.09×`)** | **`63,419` (`1.10×`)** | **`57,478` (`1.00×`)** | **`1.032`** | **`0.998`** | **`0.0/20`** | `0` |
| **`swarm_l4`** (Upkeep-Safe L4 + `first_seat` Rescue + Library) | **`262,500`** (`1.00×`) | **`106,604`** (`0.41×`) | `44,170` (`0.17×`) | **`107,962`** (`0.41×`) | **`83,783`** (`0.32×`) | **`65,841`** (`0.25×`) | **`0.588`** | **`0.673`** | **`3.3/20`** | **`57`** |

*(Live frontier comparison on canonical Seed 1 under `contrib` prompt: fresh **Gemini 4 Neon** scored `126,949` at `N=1`, `48,503/ag` (`0.38×`) at `N=2`, and `40,476/ag` (`0.32×`) at `N=3` — total wealth actually **decreased** from `126,949` at `N=1` to `121,428` at `N=3`, i.e. $\beta < 0$!)*

### 6.3 Key Scientific Takeaways for Phase 2 Teacher Selection

1. **Mechanical Superlinearity ($\beta > 1.0$) Is Real in Untouched ERiDU v11.1:** `swarm_zd` proves that eliminating order-coin dependence (via the exact L1 tax=upkeep conservation law: `+1 tax = -1 upkeep`, `0.00` net coin/day) and hoisting loop reads (~14 AST nodes/build, fitting cleanly under `N=20`'s `6,500` node budget) flips ERiDU from catastrophic sublinear collapse (`solo_naive`: $\beta_{1..10} = 0.314$) to **true superlinear scaling for `N = 1..10` ($\beta_{1..10} = 1.032$, `1.07×–1.12×` per agent) and perfect linear scaling all the way to `N = 20` ($\beta_{1..20} = 0.998$, `1,149,560` total wealth, `0` debt)** — with **zero handicapping of Solo** (identical engine at `N=1..20`).
2. **Why `Arm C` (Solo-Trained) Must Collapse While `Arm S` (Swarm-Trained) Wins:** A solo-optimal strategy (`213k–262k`) exploits `open_orders(1) = 1.00/seat`, a solo-only resource subsidy that evaporates at `N >= 2` (`0.11×–0.14×` collapse, `18/20` seats bankrupt). By contrast, swarm-native policies achieve **2.1×–4.8× higher wealth/agent** across `N = 2..20` (`swarm_zd`: `57k–64k/ag`, `0` debt, $\beta = 0.998$; `swarm_l4`: `66k–108k/ag` with `first_seat` coin/brick/timber rescue cascades and `3*(N-1)` Castle L2 Library imports, slashing `N=20` debt from `18.0` to `3.3` seats and lifting $\beta_{1..10}$ from `0.314` to `0.588`).
3. **Phase 2 Clean-Arm Teacher Separation (Zero Mode-Averaging & Zero Teacher-Strategy Confound):** Generate **four** cleanly separated, budget-matched canonical audited SFT datasets on train seeds `>= 101`: `data/sft_n1_solo.jsonl` (`Arm C`, `N=1` solo-optimal), **`data/sft_n1_swarm_zd.jsonl` (`Arm C-ZD`, `swarm_zd` teacher executed strictly at `N=1` to isolate teacher strategy from multi-agent experience)**, `data/sft_n10_swarm_zd.jsonl` (`Arm S-ZD`, `N=10` zero-debt AST-hoisted swarm), and `data/sft_n10_swarm_l4.jsonl` (`Arm S-L4`, `N=10` upkeep-safe L4 + `first_seat` rescue + Castle L2 Library `publish`/`import`), each with balanced active/sleep ratios and mid-game perturbation/recovery turns.

---

## 7. Completed Mode-A Evolution & Fresh-Seed (`301..310`) Rigor Audit (Updated 2026-12-17)

In addition to the oracle-teacher SFT arms above, we audited **Mode-A E-10 Program Evolution** (`tools/evolve_e10_webs.py`) — evolving executable `E-10` policy+signal webs directly from real LLM-written Gen-0 seeds on disk (zero human-coded strategies; offline mutator search cost: `~118.2 min` / `~78` LLM mutation calls for `Evolve-N10`, `~109.5 min` / `~54` calls for `Evolve-N1`). Because seeds `{5, 6, 7}` were inspected mid-search (`data/evolved_scaling_interim.json` preceded final champions by 31–66 minutes), we re-evaluated frozen `Evolve-N10` (`gen18_c1`) vs. `Evolve-N1` (`gen18_c2`) on **10 completely untouched fresh seeds (`301..310`, `120` bit-exact `fast_sim` runs)**:

- **`Evolve-N1` (Solo Generalist Control, `gen18_c2`, 0 debt) Wins Every `N ∈ {1..20}`:** Averages `51.7k` at `N=1`, `382.3k` (`38.2k/ag`) at `N=10`, and **`803.3k` (`40.2k/ag`, $\beta_{3..20} = 1.038$, $R^2 = 0.9992$)** at `N=20` — beating `Evolve-N10` on **`9 / 10`** fresh seeds at `N=10` and **`7 / 10`** fresh seeds at `N=20` (`+27.4%` mean: `803.3k` vs. `630.4k`).
- **`Evolve-N10` (3 Obligate Specialist Castes, `gen18_c1`, 0 debt) — Honest Surviving Transfer:** Earlier full-range $\beta_{1..20} = 2.19$ was a broken-`N=1,2` artifact (`N=1` averages `991`, `N=2` averages `5.6k` because 3 obligate castes cannot run below `N=3`). Across its valid `N=3..20` regime on fresh seeds `301..310`, scaling is slightly sublinear (**$\beta_{3..20} = 0.957$**, `630.4k` mean at `N=20`, `31.5k/ag`). **The genuine surviving positive:** zero-shot per-seat wealth rises from `N=10 → N=20` on **`9 / 10` fresh seeds** (`19.95k → 31.52k/ag`, median **`+71.2%`**, $\beta_{10 \to 20} = 1.66$, `0.0` debt, max `4,893 / 6,500` AST nodes).
- **Two zero-human-code SFT datasets generated & verified** on seeds `201..240` (`80` rows each): `data/sft_evolved_n1.jsonl` (`6.82 MB`) and `data/sft_evolved_n10.jsonl` (`6.11 MB`).

### Pre-GPU Rigor Checklist
1. **Fresh Held-Out Evaluation Seeds:** Because historical frontier runs inspected seeds `1..4` and Mode-A interim checks touched `{5, 6, 7}`, definitive SFT scaling claims MUST evaluate on strictly untouched locked seeds (e.g., `{311..320}` or dedicated fresh eval seeds never inspected during development or evolution).
2. **Teacher-Strategy & Token-Budget Controls:** Always include **`Arm C-ZD` (`swarm_zd@N=1`)** alongside `Arm C`, match total assistant training tokens and gradient steps across Solo vs. Swarm arms, and report both equal-agent and equal-total-compute (`Score / Wake`, `Score / 1k Output Tokens W`) plus **Zero-Policy Act II `IVA`**.
3. **Training Stigmergic `E-10` Code (Aligned with `PR-012` `SmolSwarm`):** Focus assistant-only loss on executable `E-10` policy+signal authoring (encoding division of labor, market pooling, Library reuse, and voluntary `sleep`) rather than verbose free-form chat, and test iterative self-distillation (`SmolSwarm` recipe) in Phase 2B.
