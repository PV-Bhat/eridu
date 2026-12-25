# Sebastian Loeschcke Ablation Protocol: Isolating Swarm Coordination from Single-Agent Compute

**Date:** 2026-12-02  
**Status:** Active experimental protocol (owner approved 2026-12-02)  
**Reviewer:** Sebastian Loeschcke (Ph.D. researcher in ML efficiency, University of Copenhagen / Pioneer Centre for AI; co-creator of LoQT, SQuAT, and M+Adam)

## 1. Core Research Criterion

> *"To me, a swarm is useful when agents are able to benefit from other parallel threads more than if they simply just ran for longer themselves. If you could show something like this is improved in your setup, then it would be quite valuable. Even more so if this would be something you could improve with training in your environment."*

This protocol converts Sebastian's criterion into **three falsifiable, cryptographically audited ablation suites** designed to cleanly separate:
1. **Structural game-rule scaling** (`ceil(N / 3)` open castle orders, monument contributor minimums `min(2, N)` / `min(3, N)`),
2. **Pure compute / horizon scaling** (one agent running longer or thinking harder),
3. **Explicit linguistic communication** (direct messages, broadcasts, free-text board posts), and
4. **Stigmergic & programmatic coordination** (public `E-10` signals, shared code library `publish`/`import`, market listings, and monument escrow).

---

## 2. Suite A — Full `N = 1` & `N = 2` Scaling + Isolated Solo Extrapolation (RUNNING NOW)

- **Launcher:** `docs/run-notes/launchers/solo_n2_rigorous_grid.py` (`v11.1` `castle`, `rules_sha256 = bb110f46...`).
- **Models:** `gpt-6.2-sol`, `gpt-6.2-astra`, `gemini-4-hydrogen`, `gemini-4-neon`, `claude-opus-5-5` (Fable deferred to weekend reset).
- **Design per model:**
  - `N = 2`: seeds `1` and `2` (`*-castle-n2-01/02`), completing the full `N ∈ {1, 2, 3, 5, 10, 20}` curve.
  - `N = 1` (Solo): `10` independent cities (`5` replicates on seed `1`: `*-solo-01-a..e`; `5` replicates on seed `2`: `*-solo-02-a..e`).
  - Automatic Act II `tools/machine_only.py --to 400` (0 LLM calls) on every completed run.
  - **Mechanical Control Baseline:** Deterministic `StewardCastle` bot across `N ∈ {1, 2, 3, 5, 10, 20}` (seeds `1..5`) to compute exact structural expectations and remove the `ceil(N / 3)` castle-order confound.
- **Metrics & Visualizations:**
  1. Extended `Findings` Figure 1 (`N ∈ {1, 2, 3, 5, 10, 20}`, median & IQR per agent, total score, score/1k tokens, score/USD).
  2. Dedicated **Swarm Advantage / Solo Extrapolation Chart:** Shared `N = k` city vs. matched-seed & bootstrap `k × (N = 1)` isolated sum (95% CI, raw score & compute-normalized) overlaid with the `StewardCastle` structural control line.

---

## 3. Suite B — Sebastian Ablation 1: Communication ON vs. OFF at Fixed `N`

Because ERiDU separates **linguistic text channels** from **programmatic stigmergy (`E-10`)** and **market price signals**, a naive binary "comm on/off" conflates three completely different mechanisms. Our 98-run forensic analysis (`(model, N)` fixed effects) ALREADY yields a sharp directional hypothesis: persistent public board posts correlate **`+0.33`** with score while ephemeral direct chat correlates **`-0.38`**. We test this causally via a **3-arm controlled ablation at fixed `N = 5` (and `N = 10` for the flagship pair)** across `gpt-6.2-sol`, `gemini-4-neon`, and `gpt-6.2-astra` (seeds `1` and `2`, 100 days + Act II to D400):

| Arm | Text Chat (`send`/`tell`/`broadcast`/`group_message`/`post`) | E-10 Cross-Agent Signals & Library (`publish`/`import`) | Shared Market (`listings`/`give`/`take`/`fill`, Orders, Monument Escrow) | Scientific Hypothesis Tested |
|---|---|---|---|---|
| **Arm A (`castle` baseline)** | ON | ON | ON | Existing canonical v11.1 runs (0 extra cost!). |
| **Arm B (`stigmergy_only`)** | **OFF** | ON | ON | Tests whether silencing direct chat/posts preserves or improves performance via E-10 signals + market stigmergy (and tests whether Astra's Day-39 memetic guild-hall breakthrough requires broadcast text!). |
| **Arm C (`market_only`)** | **OFF** | **OFF** (local-only signals, no cross-seat reads, no library) | ON | Isolates pure Hayekian price/escrow coordination from explicit cross-agent `E-10` programmatic coupling (especially decisive for `Neon` vs `Sol`). |

**Fingerprint Isolation Rule:** Suite B runs inside a dedicated git worktree (`exp/sebastian-comm-ablation`) so `main`'s canonical `v11.1` `rules_sha256` (`bb110f46...`) is never perturbed while `v11.1` scaling games run or audit. Each ablation arm carries its own reproducible `rules_sha256`, clean manual wording (removing disabled channels so prompts don't waste tokens or confuse agents), and full `eridu/audit.py` proof verification.

---

## 4. Suite C — Sebastian Ablation 2: Equal-Compute Single Agent vs. Swarm

Honoring Pruthvi's methodological observation — *giving 1 agent `k×` actions per day bypasses autonomous multi-actor coordination* — we test Sebastian's *"more useful than simply running longer themselves"* question via **two clean, zero-engine-change arms** (using existing `v11.1` `rules_sha256 = bb110f46...`):

1. **Arm C1 — Single Agent Running Longer (`N = 1, 300–500 days` vs `N = 5, 100 days`):**
   - Same `500` total agent-days (`1 × 500` serial vs `5 × 100` parallel) on identical `seed = 1, 2`.
   - Reports BOTH raw score at matched agent-days (`D500` solo vs `D100` 5-agent) AND **matched-compute score** (total tokens / USD / wakes), plus compounding-adjusted comparison (`N = 1` Act I to D100 + Act II to D500 vs `N = 1` Act I full 500 days!).
2. **Arm C2 — High-Effort Solo vs. Lower-Effort Swarm (`N = 1 @high` vs `N = 3/5 @low` or `@medium`):**
   - Tests whether concentrating inference depth into one smarter/longer-thinking agent beats spreading the same token/credit budget across parallel autonomous peers.
   - Directly maps onto Sebastian's efficiency lens (compute-optimal allocation across *serial reasoning depth* vs *parallel agent width* vs *compiled E-10 automation*).

---

## 5. RL / Post-Training Readiness (Sebastian's Open Question)

ERiDU is structurally well-suited as an **RLVR / multi-agent post-training environment** for teaching models *when to sleep, how to compile E-10 stigmergic institutions, avoid Day-1 cognitive loafing, and prevent compiled horizon overfitting*:
- **Deterministic verifiable rewards:** Exact integer `Score(D100)`, `Compute Surplus`, and `Act II Autonomous Multiple (D400 / D100)` with zero LLM judge variance.
- **Anti-hacking proofs:** `eridu/audit.py` enforces exact rule replay, byte-span delivery, and absence checks (preventing covert channels or prompt-leak exploits).
- **Rich intermediate credit assignment:** Policy firing rates, library import counts (institutional utility), causal signal depth, and monument completion milestones provide clean dense shaping or curriculum signals without reward-hacking the final economic objective.
