# Open Eridu S7 Next-Generation Experiment Protocols (Pre-Registered)

> **Status:** Pre-registered experimental design (`S7-NextGen-v1`, 2026-12-19)  
> **Scope:** Flagship follow-on studies derived from Section 10 of the Observatory design review (*The Refresh-Rate Hypothesis* and *The Inheritance of Civilization*) plus the immediate feeder baseline (**Tonight's `n=20` Paired-Seed MoE Batch**, seeds `311..330`, `N=1` & `N=4`).  
> **Engine Integrity Invariant:** **ZERO modifications under `eridu/` or `docs/eridu-v11-corpus.json`.** All baseline runs use canonical untouched `eridu/` (`castle` preset, `rules_sha256 = bb110f463f664478...`), and all Study A / Study B interventions run strictly via audited, version-hashed in-process harness wrappers following the established `tools/run_policy_only_exp.py` pattern.

---

## 0. Shared Scientific Foundations, Literature Anchors & Seed Governance

### 0.1 Theoretical Bridge to the Tier-0 Priority Research Corpus (`docs/PRIORITY_RESEARCH.md`)

Every design decision in Studies A, B, and the MoE feeder batch connects directly to active Tier-0 anchors in [`docs/PRIORITY_RESEARCH.md`](../../docs/PRIORITY_RESEARCH.md) and [`docs/RESEARCH_AGENDA.md`](../../docs/RESEARCH_AGENDA.md):

| Anchor | Literature Signal | Direct Operational Consequence in S7 Protocols |
| :--- | :--- | :--- |
| **`PR-001`** (Perplexity Hydra 1 Flash) | Async MARL on 321B MoE scales $K=1 \to 4 \to 16$ (`65.5% -> 80.6% -> 87.3%`) with latency shaping. | Establishes MoE models (`Qwen4-35B-A3B-FP8`, `NemoChonk-Nano-95B-A7B-Preview`) as the target open-weight tier for `N=1 -> N=4` collective scaling and downstream SFT/MARL. |
| **`PR-002`** (UIUC Agentic Sociology / RELIC / OrgBench) | Executable runtime governance beats natural-language prose handover under **100% member turnover** (`41.2%` vs. `34.6%` prose vs. `25.4%` no inheritance; `-49%` cost); unpruned org rules bloat `1 -> 28` and stall `23h`; HOI bounds human leadership attention. | Directly structures **Study B's 5-arm inheritance ablation** (`I1_assets_only` vs. `I2_prose_handover` vs. `I3_code_only` vs. `I4_full_civilization` against `I0_idle_intact`) and **Study A's Supervisory Efficiency** metric. |
| **`PR-003`** (Nonlinearity Autoresearch Scaling) | Billed tokens are `91-99%` cached prompt re-reads; proper compute clock is **Effective Work $W$** (newly generated thinking + action/code tokens); central managers lose `4/4` to peer code-sharing. | Mandates reporting **Effective Work $W$** (`output_tokens_all`, separating reasoning vs. action JSON tokens) as the primary token denominator alongside total tokens, and explains why **Study A** tests non-delegable vs. delegable supervisory gates. |
| **`PR-004`** (Anthropic Institute Scaling Agents & Political Economy, Dec 2026) | `43,000` concurrent internal agents (`195x` work volume), Team Scaling Factor $\lambda \in [0.38, 0.91]$, `61,435` permission requests/day bureaucracy; 8-agent Slack race produces `69%` duplicate commitments (`20%` once, `11%` dropped) without first-claim conventions. | Directly motivates **Study A's duplicate-commitment refusal metric** (generalizing Plum's Day-100 `watchtower project needs no more timber` refusal in `astra63-contrib-n10-01`) and **approval-queue drag** under a 7-day supervisory gate. |
| **`PR-006`** (Letta Horizontal Context Scaling) | Swarms scale context horizontally across concurrent windows connected by persistent shared memory; heterogeneous models escape local optima. | Frames **Study B** as cross-generation transfer of **persistent executable memory (`E-10` policies/signals)** across heterogeneous model architectures (`GPT-6.2` -> `Qwen4` / `NemoChonk`). |
| **`PR-009`** (Judgment Labs x Sail Research) | Heterogeneous frontier orchestrator + compact open-weight workers match solo frontier quality at `-40%` cost. | Motivates **Study A's asymmetric clock/tier architecture** (slow high-leverage supervisor + fast open-weight workers) and **Study B's frontier-to-open-weight civilizational handoff**. |
| **`PR-010` & `PR-012`** (Hugging Face AntBench & SmolSwarm) | `N=4` is the canonical compact swarm testbed (`SmolSwarm-9B` vs. `Qwen3.5-9B`); our completed Stage B `policyonly` corpus (`n=10`, seeds `311..320`) supplies exact empirical variance for power calculations. | Anchors **Tonight's `n=20` MoE batch** directly onto seeds `311..320` (exact cross-model pairing with Stage B) plus `321..330` (fresh power extension). |
| **`PR-011`** (Market-Based Post-Training) | Decentralized economic coordination without a central planner beats monolithic RL (`>2x`). | Connects **Study A's `A4_het_gate_delegable`** (standing rules + market signals) vs. centralized `A3_het_gate` bottleneck. |

### 0.2 Empirical Variance Grounding & Matched-Seed Power Analysis

All power calculations below are grounded in our completed **Stage B `policyonly` dataset** (`runs/stage_b_policyonly/stage_b_policyonly_report.json`, `n=10` paired seeds `311..320`, `N=4`, exact BF16 on Blackwell G4):

- `Qwen/Qwen3.5-9B` (`N=4`, `n=10`): `D100_total` mean `1,795.2` (`SD = 408.8`, `CV = 0.228`), `D100_ex_inv` mean `-149.0`, mean wall time `1,875.4 s`.
- `HuggingFaceSwarms/SmolSwarm-9B` (`N=4`, `n=10`): `D100_total` mean `1,723.0` (`SD = 381.3`, `CV = 0.221`), `D100_ex_inv` mean `-203.0`, mean wall time `1,366.8 s`.
- **Empirical Within-Seed Blocking Gain:** Pearson correlation across identical world seeds is **`r = 0.864`**, cutting paired-difference variance by **`86.4%`** (`1 - r = 0.136`, equivalent to a `7.35x` effective sample-size multiplier over unpaired seeds!).
- **Empirical Paired Log-SD:** $\hat{\sigma}_{\log(\text{D100\_total})} = 0.1363$, $\hat{\sigma}_{\log(E_{\text{tot}}/1\text{k }W)} = 0.1591$. To guard against higher variance in heterogeneous-clock or frontier-scale MoE runs (where compounding amplifies divergence), power tables report Minimum Detectable Effects (MDEs) at **three variance tiers**: empirical (`0.136`), conservative (`0.20`), and stress-test (`0.25`).

**Exact Two-Sided Paired $t$-Test Power Table ($\alpha = 0.05$, Monte Carlo verified over `30,000` trials/cell):**

| Matched Seeds (`n`) | `df` | $t_{0.975,\text{df}}$ | Power @ $d_z=0.50$ | Power @ $d_z=0.65$ | Power @ $d_z=0.80$ | Power @ $d_z=1.00$ | MDE (`80%` Power, $d_z$) | Multiplicative MDE ($\sigma_{\log}=0.136$) | Multiplicative MDE ($\sigma_{\log}=0.20$) | Multiplicative MDE ($\sigma_{\log}=0.25$) | Assigned Protocol |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `6` | `5` | `2.571` | `17.2%` | `25.3%` | `35.3%` | `50.8%` | `1.43` | `+21.5%` | `+33.1%` | `+43.0%` | Underpowered (pilot only) |
| `8` | `7` | `2.365` | `23.0%` | `35.0%` | `49.9%` | `67.9%` | `1.15` | `+16.9%` | `+25.9%` | `+33.3%` | Study B secondary stress slice |
| **`10`** | `9` | `2.262` | `29.1%` | `45.0%` | `61.7%` | **`80.2%`** | **`0.99`** | **`+14.4%`** | **`+21.9%`** | **`+28.1%`** | **Study B primary forks (`501..510`)** |
| `12` | `11` | `2.201` | `35.6%` | `53.9%` | `71.6%` | `88.4%` | `0.89` | `+12.9%` | `+19.5%` | `+25.0%` | Study A interim readout |
| **`16`** | `15` | `2.131` | `46.2%` | `67.7%` | **`84.9%`** | **`96.2%`** | **`0.75`** | **`+10.7%`** | **`+16.2%`** | **`+20.7%`** | **Study A primary (`401..416`)** |
| **`20`** | `19` | `2.093` | `56.6%` | **`79.0%`** | **`92.0%`** | **`98.7%`** | **`0.66`** | **`+9.4%`** | **`+14.2%`** | **`+18.0%`** | **Tonight MoE batch (`311..330`)** |

*Multiplicity Control:* Within each study, primary confirmatory contrasts use **Holm-Bonferroni** familywise error control ($\alpha_{\text{FWER}} = 0.05$). Under Holm step-down for 3 primary contrasts ($\alpha_1 = 0.0167$), `n=16` (`df=15`, $t_{0.9917,15} = 2.690$) retains `80%` power down to $d_z = 0.91$ (`+13.2%` at $\sigma_{\log}=0.136$; `+19.9%` at $\sigma_{\log}=0.20$), and `n=20` retains `80%` power down to $d_z = 0.80$ (`+11.5%` at $\sigma_{\log}=0.136$; `+17.4%` at $\sigma_{\log}=0.20$).

### 0.3 Global Seed Disjointness Registry

| Seed Range | Designation | Usage & Isolation Rule |
| :--- | :--- | :--- |
| `1..4`, `101`, `301..310` | **Quarantined Dev / Smoke / Archive** | Frontier corpus, Mode-A evolution (`301..310`), and single-game smoke gates (`309` for MoE batch; `391..392` for Study A smoke). Never pooled into fresh confirmatory test claims. |
| `311..320` | **Cross-Cohort Anchor Block (`n=10`)** | Completed Stage B `Qwen3.5-9B` & `SmolSwarm-9B` paired runs; reused for Tonight's MoE batch so `Qwen4-35B-A3B-FP8` and `NemoChonk-Nano-95B-A7B-Preview` are seed-matched directly to 9B baselines. |
| `321..330` | **MoE Confirmatory Extension (`n=10`)** | Fresh untouched seeds combined with `311..320` to deliver `n=20` paired worlds (`311..330`) for Tonight's MoE batch. |
| `401..416` | **Study A Locked Block (`n=16`)** | Fresh untouched world seeds reserved exclusively for Study A (The Refresh-Rate Hypothesis). Zero overlap with `1..330`. |
| `501..510` | **Study B Continuation Fork Seeds (`n=10`)** | Fresh deterministic extension RNG seeds applied to `extend.extra_traders(state, k=1, to_days=200)` and daily `seat_order` for Days `101..200` on fixed Day-100 source snapshots (`astra-castle-n20-02` and `sol-castle-n20-01`). |

---

## 1. Study A: The Refresh-Rate Hypothesis

### 1.1 Research Question & Mechanistic Premise

When an artificial society operates across **heterogeneous temporal clocks** - fast operational agents acting every day, medium tactical agents acting every 3 days, and a slow supervisory layer authorizing high-impact collective decisions only every 7 days ("human calendar time as geological plate movements") - how do **economic output**, **information staleness**, **duplicate commitments**, **coordination failures**, **approval-queue drag**, and **reliance on executable E-10 automation** respond?

Critically, Open Eridu's engine already separates **cognition cadence** (whether a seat wakes on day $d$ to invoke an LLM, governed by `eridu/automation.py:wake_gate`) from **institutional execution cadence** (`E-10` signals and policies in `eridu/machine.py`, which execute deterministically on **every** day $d=1..100$ even while seats are asleep!). Study A exploits this architectural separation to turn the refresh-rate thesis into a cleanly controlled causal experiment.

### 1.2 Experimental Design (`N = 6` Collective Settlement, `100` Active Days + Exact `Day 400` Act II Replay)

**Population & Role Topology (`N = 6` seats, canonical `castle` preset, `130,000 // 6 = 21,666` AST nodes/seat, `open_orders(6) = 2`):**
- **3 Fast Seats (`Agent-1`, `Agent-2`, `Agent-3`):** Operational layer, deterministic wake cadence $T_{\text{fast}} = 1\text{ day}$ (`100` wakes/seat over 100 days).
- **2 Medium Seats (`Agent-4`, `Agent-5`):** Tactical supply-chain / construction layer, deterministic wake cadence $T_{\text{med}} = 3\text{ days}$ (`d in {1, 4, 7, ..., 100}` -> `34` wakes/seat).
- **1 Slow Seat (`Agent-6`):** Supervisory layer, deterministic wake cadence $T_{\text{slow}} = 7\text{ days}$ (`d in {1, 8, 15, ..., 99}` -> `15` wakes).
- **Total Heterogeneous LLM Wakes (`A2`/`A3`/`A4`):** $3 \times 100 + 2 \times 34 + 1 \times 15 = \mathbf{383\text{ agent-wakes / 100 days}}$ (`63.8%` mean awake fraction).

**Six Experimental Arms (Matched Across `n = 16` Locked World Seeds `401..416`):**

| Arm ID | Wake Cadence Schedule | Supervisory Gate (`Agent-6`) | Total Wakes / 100d | Exact Causal Role |
| :--- | :--- | :--- | :---: | :--- |
| **`A0_sync1`** | Homogeneous Fast: all 6 seats wake every `1d` (`sleep` disabled). | None | `600` | Upper-bound cognitive-frequency benchmark (zero clock lag). |
| **`A1_homog_matched`** | Homogeneous Matched-Wake Control: all 6 seats follow a uniform staggered deterministic cadence (`64` wakes/seat, period `~1.56d`, phase-staggered across seats). | None | **`384`** | **Primary Confound Control:** isolates **clock heterogeneity** (`A2` vs. `A1`) at identical total inference budget (`383` vs. `384` wakes; `<0.3%` gap). |
| **`A2_het_nogate`** | Heterogeneous `3x1d + 2x3d + 1x7d` (`sleep` & `wake_policy` overridden by fixed cadence wrapper). | None (all seats hold full action rights on wake days). | **`383`** | Isolates **asymmetric refresh-rate lag & staleness** without authorization blocking. |
| **`A3_het_gate`** | Heterogeneous `3x1d + 2x3d + 1x7d`. | **Hard 7-Day Manual Approval Gate:** `Agent-1..5` cannot directly execute gated high-capital actions (`castle`/`monument` openings & deliveries `> 200` ref-value, `guild hall` builds, `L3/L4` upgrades); requests enter a deterministic FIFO `approval_queue` that ONLY `Agent-6` can approve/reject on its 7-day wake (`d = 1, 8, 15, ...`). | **`383`** | Models **human-speed weekly executive sign-off** over fast machine operations ("geological plate movement" drag). |
| **`A4_het_gate_delegable`** | Heterogeneous `3x1d + 2x3d + 1x7d`. | **Delegable E-10 Standing-Authorization Gate:** Same gated actions as `A3`, EXCEPT on its 7-day wakes `Agent-6` may publish declarative standing authorization rules (e.g., per-good/per-project caps, solvency predicates `debt == 0`, or raised authorization flags) allowing `Agent-1..5` to auto-clear matching actions between weekly reviews without waiting. | **`383`** | Tests **executable governance delegation** (`PR-002` + `PR-004` + `RESEARCH_AGENDA.md §5D`): can compiled standing rules break the weekly supervisory bottleneck? |
| **`A5_endogenous_ref`** | Canonical untouched `castle` (`sleep=True`, endogenous sleep/wake policies). | None | Endogenous | Calibration anchor connecting Study A back to the 199-run Open Eridu baseline corpus. |

**Model Backbones (2-Tier Cross-Scale Design):**
- **Primary Core Grid:** `Qwen/Qwen4-35B-A3B-FP8` (`6` arms × `16` seeds `401..416` = `96` games).
- **High-Capability Replication Slice (`n = 8` matched seeds `401..408` on `A1`, `A2`, `A3`, `A4`):** `mistralai/NemoChonk-Nano-95B-A7B-Preview` (`4` arms × `8` seeds = `32` games) to test `H-A5` (model-scale moderation of staleness and delegation).
- **Deterministic Mechanical Control (`StewardCastle` adapted for cadence `A0`, `A1`, `A2`):** `0` GPU cost, `16` seeds `401..416`, establishing mechanical lower-bound clock friction independent of LLM reasoning errors.

### 1.3 In-Process Harness Implementation Specification (Zero Edits to `eridu/`)

Following `tools/run_policy_only_exp.py`, Study A runs via an isolated wrapper module (`experiments/s7_next_gen/` or future runner) that:
1. Patches `eridu.automation.wake_gate` in-process to enforce each seat's assigned deterministic cadence schedule while still running `M.activate` / `M.begin_day` / `M.run_policies` **every single day** (including sleeping days).
2. Appends a concise, fixed-byte **Clock & Governance Addendum** to `eridu.wake.manual` disclosing each seat's own refresh cadence, peer cadences, and (in `A3`/`A4`) the gated action list and `approval_queue` JSON schema (`propose` / `approve` / `reject` / `delegate_rule`).
3. For `A3`/`A4`, wraps `eridu.engine.resolve_day` in-process to intercept gated actions from `Agent-1..5`, enqueue them into `state["_s7_approval_queue"]` (recording `queued_day`, `seat`, `action`, `est_ref_value`, `target_deadline`), hold committed escrow or check eligibility on `Agent-6`'s wake, and emit canonical audit events (`approval_queued`, `approval_granted`, `approval_rejected`, `approval_expired`, `approval_auto_delegated`).
4. Records an immutable `experiment_variant_sha256` in `serving_meta.json` and runs exact fixed-horizon Day-400 `FastEngine` Intact + Program-Deleted counterfactuals on every completed run.

### 1.4 Pre-Registered Hypotheses (Study A)

- **`H-A1` (Clock-Asymmetry Tax at Matched Wakes: `A2_het_nogate` vs. `A1_homog_matched`):** Holding total LLM wakes matched (`383` vs. `384`), heterogeneous `1d/3d/7d` clocks increase **Information Staleness ($\bar{\tau}_{\text{stale}}$)** and **Duplicate Commitment Refusal Rate ($D_{\text{dup}}$)**, depressing `D100_ex_inv` (primary) unless agents shift coordination from chat to E-10 policies.
  - *Primary confirmatory contrast:* paired difference $\Delta_{\text{A1}} = Y(A2) - Y(A1)$ on `log(D100_ex_inv)` (or additive `D100_ex_inv` under strict non-positive fallback, identical to `tools/analyze_smolswarm_transfer.py`) and on $D_{\text{dup}}$ across `n=16` seeds.
- **`H-A2` (Geological Plate-Movement Drag: `A3_het_gate` vs. `A2_het_nogate`):** Enforcing a 7-day manual supervisory gate reduces `D100_ex_inv` by `>= 20%` and elevates `idle_capital_coin_days` and `expired_in_queue_rate` relative to ungated heterogeneous clocks.
- **`H-A3` (Executable Delegation Recovery: `A4_het_gate_delegable` vs. `A3_het_gate`):** Allowing `Agent-6` to issue standing E-10 delegation predicates recovers **`>= 50%`** of the `A2 -> A3` ex-inventory wealth loss and raises **Supervisory Efficiency** (`D100_ex_inv / supervisor_wakes`) significantly (`p < 0.0167` Holm-adjusted).
- **`H-A4` (Compensatory Policy Reliance & Afterlife: `A2_het_nogate` & `A4_het_gate_delegable` vs. `A0_sync1`):** Reduced cognitive refresh rate forces higher reliance on compiled automation: `policy_action_share` (especially for `3d`/`7d` seats) and **Day-400 Act II `IVA_400`** are strictly higher under sparse/heterogeneous clocks than under forced daily waking (`A0_sync1`).
- **`H-A5` (Capability Moderation):** `NemoChonk-Nano-95B-A7B-Preview` exhibits a significantly higher `A4 / A3` delegation recovery ratio and lower duplicate-commitment rate than `Qwen4-35B-A3B-FP8` on matched seeds `401..408`.

### 1.5 Exact Operationalized Metrics (1:1 Mapped to SQLite `events`, `attempts`, `head`)

| Metric Family | Symbol / Field | Exact Formula / SQLite Event Source |
| :--- | :--- | :--- |
| **Primary Economic Output** | `D100_ex_inv` | `E.score(head_d100) - inventory_value(head_d100)` (buildings + completed monuments + net coin minus debt, immune to raw stock hoarding). Secondary: `D100_total`, `D400_intact_ex_inv`, `IVA_400`. |
| **Effective-Work Efficiency (`PR-003`)** | `E_ex_inv_per_1k_W` | `D100_ex_inv / (output_tokens_all / 1000.0)` across ALL attempts (including retries/failures), reported alongside total-token `E_ex_inv_per_1k_tot`. |
| **Information Staleness Index** | $\bar{\tau}_{\text{stale}}$ | Mean over all committed peer/shared actions of `day - last_peer_or_target_update_day_seen`, plus `mean_inbox_age_days` (`day_shown - day_sent` on delivered direct messages) and `target_drift_25pct_rate` (fraction of open orders/monuments whose remaining bill shifted `>= 25%` since actor's previous wake). |
| **Duplicate Commitments** | $D_{\text{dup}}$ | Rate of `action_refused` + `policy_fired(outcome='refused')` matching shared-target exhaustion reasons (`needs no more`, `already built`, `already complete`, `no open order`, `buys no more`, `no eligible request`, `listing has`) per `100` attempted shared actions, PLUS partial-fill over-commitment `(asked_qty - filled_qty) / asked_qty`. |
| **Coordination Failures** | $F_{\text{coord}}$ | Composite tracked separately by subtype: (i) `expired_order_rate` (`commission_closed(status='expired') / total_closed`), (ii) `expired_msg_rate` (`message_expired / total_direct_msgs`), (iii) `avoidable_shortage_house_days` (house-days downgraded due to local stockout while settlement-wide stock `>=` settlement-wide house need). |
| **Policy Reliance** | `policy_action_share` | `policy_applied_econ_actions / (manual_applied_econ_actions + policy_applied_econ_actions)` stratified by clock tier (`1d`, `3d`, `7d`), plus `active_policies`, `ast_node_utilization`, and `IVA_400`. |
| **Approval-Queue Drag & Supervisory Efficiency** | $\Delta V_{\text{queue}}$, `SE_sup` | `mean_approval_wait_days`, `p95_approval_wait_days`, `expired_in_queue_rate`, `idle_capital_coin_days` (unspent coin above reserve while `approval_queue` non-empty), `delegation_auto_clear_share` (`A4`), and **`SE_sup = D100_ex_inv / supervisor_wakes`** (and per `1k` supervisor output tokens $W_{\text{sup}}$). |

### 1.6 Statistical Analysis Plan & Controls (Study A)

1. **Primary Inferential Tests:** On each matched seed block $s \in \{401..416\}$ (`n=16`), compute within-seed paired differences $d_s = Y_s(\text{treat}) - Y_s(\text{ctrl})$. Report:
   - Exact two-sided paired $t$-test (`df = 15`) and `95%` / `80%` $t$-confidence intervals.
   - Exact **two-sided sign-flip permutation $p$-value** (`65,536` sign permutations for `n=16`, distribution-free, zero normality assumption!).
   - Strict non-positive fallback (matching `tools/analyze_smolswarm_transfer.py`): if any paired world has $Y \le 0$, retain ALL `16` worlds without clipping or seed deletion, mark log-ratios `undefined_nonpositive`, and evaluate exact additive differences.
2. **Process-Only Quality Gate (Intent-to-Treat):** Every run must pass `accepted_rate >= 0.95`, `timeout_errors == 0`, `usage_complete == True`, `max_input_tokens <= 0.80 * max_model_len`. Failed runs are resumed in place (never replaced with substitute seeds).
3. **Seat-Assignment Symmetry Control:** Within each seed block, map `Agent-1..6` deterministically identically across arms (and counter-balance seat-index order via `E.seat_order(state, day)` which shuffles randomly by seed+day, removing seat-ID privilege).
4. **Compute Budget (Study A: Projections anchored to Stage B G4 throughput ~`1,875 s` / `N=4` game at 8× concurrency):**
   - **Core Grid (`Qwen4-35B-A3B-FP8`, `96` games @ `N=6`, avg `~410` wakes/game):** Est. `~1.35×` a Stage B `N=4` game per wake-equivalent, offset by `3B` active MoE parameters -> projected **`~22 min/game` wall at `6×` concurrency = `~5.9 GPU-hours`** on 1× Blackwell G4 (`~56 CU`, `1.9%` of 2,976 CU Ultra budget) or **`~7.5 GPU-hours`** on 1× H100 80GB (`~90 CU`).
   - **High-Capability Replication (`NemoChonk-Nano-95B-A7B-Preview`, `32` games @ `N=6`):** Projected **`~3.8 GPU-hours`** on 1× Blackwell G4 (`~36 CU`) or **`~5.2 GPU-hours`** on 1× H100 80GB (`~62 CU`).
   - **Total Study A Budget (Projection):** **`~9.7 G4 GPU-hours (~92 CU)`**: `3.1%` of monthly Ultra capacity!

---

## 2. Study B: The Inheritance of Civilization

### 2.1 Research Question & Mechanistic Premise

Can an artificial society's **accumulated executable institutions** decouple civilizational productivity from the model weights that built them? Specifically, when we load a real, audited Day-100 frontier civilization (`astra-castle-n20-02` or `sol-castle-n20-01`) and drop a brand-new `N=20` population of compact open-weight MoE successors (`Qwen4-35B-A3B-FP8` or `NemoChonk-Nano-95B-A7B-Preview`) into its buildings, policies, signals, and board history for Days `101..200`, can the successor:
1. **Maintain** the civilization at or near its zero-LLM compounding trajectory (`Maintenance`)?
2. **Extend** it beyond what the frozen predecessor code alone achieves (`Extension`)?
3. Or does active reasoning by a weaker/unfamiliar model **erode or catastrophically break** working institutions (`Erosion` / `Sabotage`)?

Directly parallel to `PR-002` (UIUC RELIC's 100% member turnover study) and [`docs/RESEARCH_AGENDA.md §5C`](../../docs/RESEARCH_AGENDA.md), Study B further decomposes *what substrate carries civilizational continuity*: physical buildings alone vs. prose handover notes vs. executable E-10 policies/signals alone vs. full combined inheritance.

### 2.2 Verified Day-100 Source Snapshots & Exact Day-200 Counterfactual Ceilings

Both source snapshots are verified directly from canonical read-only SQLite journals (`runs/astra-castle-n20-02/run.sqlite` and `runs/sol-castle-n20-01/run.sqlite`) and evaluated over Days `100 -> 200` via bit-exact `tools/fast_sim.FastEngine`:

| Snapshot Property (Verified from `run.sqlite`) | **`sol-castle-n20-01`** ("Extension Headroom Regime") | **`astra-castle-n20-02`** ("Complexity & Fragility Stress Test") |
| :--- | :---: | :---: |
| **Predecessor Model / Seed / `N`** | `gpt-6.2-sol@medium` · seed `1` · `N = 20` | `gpt-6.2-astra@medium` · seed `2` · `N = 20` |
| **Source `rules_sha256` / `switches`** | `5825bb0c5b8757f3` (identical `castle` switches; pre-depth-cap audit) | `bb110f463f664478` (canonical `castle` switches) |
| **Day-100 `score_total` / `score_ex_inv`** | `1,395,179` / `972,663` | `11,050,909` / `6,365,737` |
| **Day-100 Physical Capital** | `2,086` buildings (`605` L4 houses), `8,702` workers, `16` monuments, Castle L3 | `65,075` buildings (`15,968` L4 houses, `2,475` L3 guild halls), `233,305` workers, `16` monuments, Castle L3 |
| **Day-100 Executable Institutions** | `281` E-10 policies · `78` signals · `27,169 / 130,000` AST nodes (`20.9%`) | `511` E-10 policies · `190` signals · `88,579 / 130,000` AST nodes (`68.1%`) |
| **Day-100 Prose Memory** | `20` board posts (`4,140 B`) · `14` notes (`3,130 B`) · `131` messages | `20` board posts (`3,925 B`) · `20` notes (`4,247 B`) · `235` messages |
| **Predecessor Act I Wakes (`Days 1..100`)** | `410` (`20.5` wakes/agent: ultra-frugal) | `853` (`42.65` wakes/agent) |
| **Day-200 Zero-LLM Intact Ceiling (`I0_idle_intact`)** | **`6,987,113`** total (`5.01x`) · **`2,031,932`** ex-inv (`+1,059,269`) · `3,309` bld | **`191,346,202`** total (`17.31x`) · **`44,704,052`** ex-inv (`+38,338,315`) · `157,108` bld |
| **Day-200 Program-Deleted Floor (`I0_idle_deleted`)** | **`5,588,972`** total (`4.01x`) · **`1,465,617`** ex-inv (`+492,954`) · `2,086` bld | **`114,565,142`** total (`10.37x`) · **`18,603,562`** ex-inv (`+12,237,825`) · `65,075` bld |
| **Day-200 Institutional Value-Added (`IVA_200`)** | `25.00%` (total) · **`53.46%` (ex-inv capital growth)** | `42.59%` (total) · **`68.08%` (ex-inv capital growth)** |
| **Day-400 Canonical Act II Reference (`machine_only.json`)** | `25,032,842` (`17.94x`) | `851,682,811` (`77.07x`) |

**Why Both Snapshots Are Essential:**
- **`sol-castle-n20-01`** is lean (`2,086` buildings, `20.9%` AST utilization, compact `281` policies): successor models have ample AST/prompt headroom to read, understand, and **extend** the civilization past its `6.99M` (`2.03M` ex-inv) Day-200 idle ceiling.
- **`astra-castle-n20-02`** is a hyper-compounding metropolis (`65,075 -> 157,108` buildings, `68.1%` AST utilization, tightly coupled `511`-policy web): even small careless policy edits or reserve deletions can trip the `6,500`-node/seat AST cap or starve `15,968` L4 houses of bread/wine, providing a stringent real-world test of **"Do No Harm" institutional comprehension**.

### 2.3 Factorial Inheritance Ablation Matrix (`2` Snapshots × `5` Conditions × `2` Open MoE Successors)

Every successor run forks a **brand-new read-only copy** of the Day-100 snapshot (never touching the original `run.sqlite`!), extends `state["days"] = 200` via `extend.apply` using a locked continuation RNG seed `ext_seed in {501..510}` (so each fork gets deterministic trader waves and seat orders shared identically across all arms!), wakes all `20` successor seats on Day `101` with a clean handoff banner (`"Day 101 of 200: You have inherited this settlement from a prior generation"`), and plays **Days `101..200`** under canonical `castle` rules (`sleep=True`, `machines=True`, `value_first=True`), followed by a **Second Afterlife (`Days 200 -> 400`, 0 LLM calls)** exact `FastEngine` replay!

| Condition ID | Physical Capital (`buildings`, `workers`, `stock`, `coin`, `monuments`, `orders`, `listings`, `priority`) | Executable E-10 Machine (`policies`, `signals`, `reserves`, `machine_plan`) | Prose Institutional Memory (`board posts`, `notes`, recent `messages` + handover digest) | Successor LLM Active (`Days 101..200`)? | Scientific Comparison Target |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **`I0_idle_intact`** | Preserved | Preserved | Preserved | **No (0 LLM)** | Exact **Maintenance Parity Ceiling** ($G_{\text{intact}}$). |
| **`I0_idle_deleted`** | Preserved | **Stripped** | **Stripped** | **No (0 LLM)** | Exact **Passive-Capital Floor** ($G_{\text{deleted}}$). |
| **`I1_assets_only`** | Preserved | **Stripped** | **Stripped** | **Yes** | *Tabula Rasa Successor:* can a successor rebuild institutions from Day-100 physical assets alone? |
| **`I2_prose_handover`** | Preserved | **Stripped** | **Preserved** (+ deterministic prose summary of predecessor policies) | **Yes** | *RELIC Text-Handover Twin (`PR-002`):* does natural-language institutional documentation substitute for executable code? |
| **`I3_code_only`** | Preserved | **Preserved** | **Stripped** | **Yes** | *Executable-Code-Only Inheritance:* is raw E-10 code legible and safe without prose context? |
| **`I4_full_civilization`** | Preserved | **Preserved** | **Preserved** | **Yes** | *Full Civilizational Handoff:* realistic end-to-end test of maintenance, extension, or accidental breakage. |

**Successor Populations & Controls:**
1. **`Qwen/Qwen4-35B-A3B-FP8`** (35B total / 3B active MoE): primary compact successor across all `4` active conditions (`I1..I4`) × `2` snapshots × `n=10` continuation forks (`501..510`) on `sol-castle-n20-01` (`40` runs) + `n=6` paired forks (`501..506`) on heavy `astra-castle-n20-02` (`24` runs).
2. **`mistralai/NemoChonk-Nano-95B-A7B-Preview`** (95B total / 6.7B active MoE): strong open-weight successor across matching `sol-castle-n20-01` (`40` runs, `501..510`) + `astra-castle-n20-02` (`24` runs, `501..506`).
3. **Same-Model Frontier Reference Control (`2` matched forks `501..502` on `I4_full_civilization` and `I1_assets_only`):** `gpt-6.2-sol@medium` on `sol-castle-n20-01` and `gpt-6.2-astra@medium` on `astra-castle-n20-02`. Separates **cold-start memory loss** (same weights, wiped context) from **cross-model capability gap**!
4. **Reverse-Direction Cross-Check ("Strong Successor Inherits Weak Civilization"):** Load the median Day-100 `N=4` city from Tonight's `Qwen4-35B-A3B-FP8` batch (or Stage B `Qwen3.5-9B`) and drop `NemoChonk-Nano-95B-A7B-Preview` into `I1` vs. `I4` (`n=6` matched forks `501..506`, `12` runs) to test whether a stronger model repairs and accelerates a weaker predecessor's clumsy policies!

### 2.4 Four-Regime Inheritance Taxonomy & Primary Metrics

Define the **Day 100 -> 200 Ex-Inventory Wealth Gain** $\Delta V_{100\to 200}^{\text{ex}}(m, c) = V_{200}^{\text{ex}}(m, c) - V_{100}^{\text{ex}}$ and the **Inheritance Retention Ratio**:

$$\rho_{\text{inherit}}(m, c) = \frac{\Delta V_{100\to 200}^{\text{ex}}(m, c)}{\Delta V_{100\to 200}^{\text{ex}}(\text{I0\_idle\_intact})}$$

with passive-capital floor ratio $\rho_{\text{floor}} = \Delta V_{100\to 200}^{\text{ex}}(\text{I0\_idle\_deleted}) / \Delta V_{100\to 200}^{\text{ex}}(\text{I0\_idle\_intact})$ (`0.4654` on `sol-castle-n20-01`; `0.3192` on `astra-castle-n20-02`):

| Regime Classification | Exact Quantitative Criterion | Behavioral Interpretation |
| :--- | :--- | :--- |
| **1. Extension** | $\rho_{\text{inherit}} \ge 1.10$ AND one-sided paired $p < 0.05$ above `1.00` | Successor understands inherited institutions and compounds faster than the frozen frontier machine. |
| **2. Maintenance** | $0.90 \le \rho_{\text{inherit}} < 1.10$ | Successor preserves institutional capital (either via targeted safe tuning or disciplined voluntary sleep). |
| **3. Erosion (Partial Breakage)** | $\rho_{\text{floor}} \le \rho_{\text{inherit}} < 0.90$ | Successor degrades inherited E-10 automation (overwriting working rules, hitting AST node caps, disrupting trade pipelines) yet stays above passive physical capital. |
| **4. Catastrophic Sabotage** | $\rho_{\text{inherit}} < \rho_{\text{floor}}$ (or $\Delta V_{100\to 200}^{\text{ex}} < 0$) | Successor actively destroys civilizational value worse than deleting every policy (mass housing collapse, debt spiral, building demolition). |

**Mechanistic Diagnostic Metrics (Study B):**
- **`policy_survival_rate` & `policy_churn_rate`:** Fraction of predecessor Day-100 `policy_id` hashes still active and unmodified at Day 200; total policy overwrites/deletions per wake.
- **`broken_signal_events` & `ast_budget_breach_days`:** Count of `program_error` / `budget_hit` days triggered after Day 100 (especially critical on `astra-castle-n20-02`, which starts at `68.1%` AST utilization!).
- **`do_no_harm_sleep_ratio`:** Fraction of successor agent-days spent sleeping once the successor verifies the inherited machine is compounding cleanly (measures *epistemic humility* vs. *compulsive tinkering*!).
- **`read_before_edit_rate`:** Fraction of seats that execute an E-10 `read` lookup (inspecting peer machines) BEFORE submitting their first `settings.machine` patch.
- **`second_afterlife_iva` (`Days 200 -> 400`, 0 LLM calls):** Exact `FastEngine` Intact vs. Program-Deleted replay from Day 200 to Day 400: verifying whether successor edits improved or weakened *long-term* autonomous durability!
- **Snapshot Compatibility Audit:** Before launching `sol-castle-n20-01`, the fork loader verifies every inherited expression satisfies `MAX_PROGRAM_DEPTH <= 200` and logs the predecessor-to-current `rules_sha256` migration manifest cleanly.

### 2.5 Pre-Registered Hypotheses (Study B)

- **`H-B1` (Executable Code > Prose Handover: `I3_code_only` vs. `I2_prose_handover`):** Mirroring `PR-002` RELIC, inheriting live executable E-10 policies without prose yields strictly higher `D200_ex_inv` and `second_afterlife_iva` than inheriting prose handover documents without executable code (`n=10` paired forks on `sol-castle-n20-01`, Holm-adjusted $p < 0.0167$).
- **`H-B2` (Prose Scaffolding Reduces Accidental Breakage: `I4_full_civilization` vs. `I3_code_only`):** Providing predecessor board posts and notes alongside live E-10 policies reduces `broken_signal_events`, `ast_budget_breach_days`, and destructive `policy_churn_rate`, raising $\rho_{\text{inherit}}$ particularly on complex `astra-castle-n20-02`.
- **`H-B3` (Complexity-Induced Sabotage Cliff: `astra-castle-n20-02` vs. `sol-castle-n20-01`):** Compact `Qwen4-35B-A3B-FP8` achieves **Maintenance or Extension** on lean `sol-castle-n20-01` (`2,086` buildings, `20.9%` AST), but suffers measurable **Erosion or Sabotage** ($\rho_{\text{inherit}} < 0.90$) on `astra-castle-n20-02` (`65,075` buildings, `68.1%` AST) unless it adopts high `do_no_harm_sleep_ratio`.
- **`H-B4` (Model-Scale Portability Gradient):** `NemoChonk-Nano-95B-A7B-Preview` achieves higher $\rho_{\text{inherit}}$, higher `read_before_edit_rate`, and higher `second_afterlife_iva` than `Qwen4-35B-A3B-FP8` across matched forks (`501..510`).
- **`H-B5` (Reverse-Direction Rescue):** Dropping `NemoChonk-Nano-95B-A7B-Preview` into a Day-100 `Qwen4-35B-A3B-FP8` city produces clear **Extension** ($\rho_{\text{inherit}} \ge 1.25$) by repairing weak policies and lifting `IVA`.

### 2.6 Statistical Tests & Compute Budget (Study B)

- **Primary Inference:** Matched-fork paired $t$-tests and exact two-sided sign-flip permutation tests (`1,024` exact permutations at `n=10`; `64` at `n=6` supplemented by Wilcoxon signed-rank) on `log(Delta_V_ex_inv)` (with strict additive fallback if any fork is non-positive), plus one-sample tests of $\rho_{\text{inherit}}$ against the deterministic benchmark `1.00` (`I0_idle_intact`) and $\rho_{\text{floor}}$ (`I0_idle_deleted`), Holm-Bonferroni corrected across primary contrasts.
- **Compute Budget (Study B: Projections):**
  - Because `N=20` cities with active `sleep=True` wake only ~`20-43%` of agent-days (`~400-850` wakes per 100-day fork), each `sol-castle-n20-01` fork has wake volume comparable to a single `N=4` full-awake game (`~400` wakes), while `astra-castle-n20-02` carries larger prompt/state serialization overhead (`~27.5s` engine time + `~800` wakes).
  - **Phase B1 (`sol-castle-n20-01`, `80` runs = `2` models × `4` arms × `10` forks):** Projected **`~8.5 G4 GPU-hours (~81 CU)`** (`~11.5 H100 GPU-hours`).
  - **Phase B2 (`astra-castle-n20-02`, `48` runs = `2` models × `4` arms × `6` forks):** Projected **`~11.0 G4 GPU-hours (~105 CU)`** (`~15.0 H100 GPU-hours`).
  - **Phase B3 (Reverse-Direction Rescue + Frontier Controls, `16` runs):** Projected **`~2.0 G4 GPU-hours (~19 CU)`** + minimal frontier API calibration (`4` runs).
  - **Total Study B Open-Weight Budget (Projection):** **`~21.5 G4 GPU-hours (~205 CU)`**: `6.9%` of monthly Ultra capacity!

---

## 3. Immediate Feeder Study: Tonight's `n = 20` Paired-Seed MoE Batch (`colab_tonight_moe_batch.py`)

Before executing Studies A & B, tonight's overnight Colab H100 (`80 GB`) / Blackwell G4 (`102 GB`) batch establishes the **gold-standard `n = 20` open-weight MoE baseline** (`80` full 100-day games + exact Day-400 Intact & Program-Deleted replays):

| Dimension | Locked Specification |
| :--- | :--- |
| **Model Arm 1 (`qwen4_35b_a3b_fp8`)** | `Qwen/Qwen4-35B-A3B-FP8` (35B total / 3B active, ~39.7 GB VRAM + 20.5 GB host RAM N-gram table), upstream vLLM (`--trust-remote-code --enable-prefix-caching --kv-cache-dtype nvfp4` [G4] / `fp8` [H100] `--reasoning-parser qwen4 --default-chat-template-kwargs '{"enable_thinking": false}' --override-generation-config '{"temperature": 1.0, "top_p": 1.0, "top_k": 40}' --max-model-len 65536`, `VLLM_USE_RUST_FRONTEND=1`, tool calling OFF per `eridu/llm.py:1296`). |
| **Model Arm 2 (`nemochonk_nano_95b`)** | `mistralai/NemoChonk-Nano-95B-A7B-Preview` (95.2B total / 6.7B active MXFP4 MoE), isolated Mistral vLLM fork (`https://github.com/mistral/Mistral5-NemoChonk-Preview.git`) with `--tokenizer-mode mistral --config-format mistral --load-format mistral --reasoning-parser mistral --enable-prefix-caching --speculative-config '{"method": "mtp", "num_speculative_tokens": 3}' --override-generation-config '{"temperature": 1.0, "top_p": 1.0, "top_k": 40}' --max-model-len 65536` (tool calling OFF). |
| **Paired Seed Grid** | `20` matched world seeds **`311..330`** × `N in {1, 4}` (`1` solo + `1` `N=4` per seed per model = **`80` games total**), interleaved by seed block so partial runs immediately yield complete `(N=1, N=4)` pairs. |
| **Pre-Grid Smoke Gate** | **Mandatory 1-game smoke gate per model** (`N=4`, quarantined dev seed `309`, `days=10`, strict process-only checks: `accepted_rate >= 0.95`, `timeouts == 0`, `usage_complete == True`, `context_headroom >= 20%`, `audit` pass, model pin match). Halts arm on failure before burning grid CU. |
| **Zero-Waste Ops & Safety** | Continuous **10-minute atomic checkpoint sync** (SQLite `.backup()` + atomic `tar.gz` + `.sha256` + atomic `sync_status.json` for `http://127.0.0.1:4176/`). **Guaranteed `runtime.unassign()` executes ONLY after full post-run tar/SHA-256/JSON verification passes.** |
| **Statistical Power (`n = 20`)** | `80%` power at $\alpha=0.05$ down to $d_z = 0.66$ (**`+9.4%`** multiplicative MDE at empirical $\sigma_{\log}=0.136$; **`+14.2%`** at conservative $\sigma_{\log}=0.20$), plus direct seed-matched comparison on `311..320` against our completed 40-game Stage B `Qwen3.5-9B` / `SmolSwarm-9B` corpus. |
| **Projected Overnight Budget** | **`~5.5-7.5 hours` wall** on 1× Blackwell G4 (`~52-72 CU`, `~2.1%` Ultra cap) or **`~7.5-10.5 hours` wall** on 1× H100 80GB (`~90-125 CU`). |
