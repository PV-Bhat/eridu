# Google DeepMind x Kaggle $5M Benchmark Fund: Submission Package for OpenERiDU

**Prepared:** 2026-12-23 (OpenERiDU Autonomous Scientific Release Sprint)
**Target Program:** Google DeepMind x Kaggle $5M Benchmark Fund (Dec 19, 2026 Request for Benchmarks)
**Primary Source Artifacts:**
- Full Proposal Draft: `compass/kaggle_fund_draft.md`
- Harbor Adapter Specification: `compass/harbor_adapter_spec.md`
- Private-World Anti-Contamination Protocol: `compass/private_world_protocol.md`
- Supporting Empirical Audits: `manifest.json`, `claims_ledger.csv`, `figures/fig1.png..fig6.png`

---

## 1. Eligibility & Track Verification (Verified Dec 2026)

- **Rolling Review, Two Tracks:**
  1. **Sponsorship Track (Recommended):** Open to universities, academic labs, and non-profit research organizations (provides direct cash grants, API/compute credits, and Kaggle Forward-Deployed Engineer [FDE] integration support). **Action:** Submit via an eligible academic institutional sponsor (e.g., Technical University of Denmark [DTU] or partner university lab) to unlock full cash + compute sponsorship.
  2. **Partnerships Track (Fallback):** Open to for-profit organizations and independent commercial labs (focuses on benchmark hosting, private evaluation execution, and leaderboard visibility rather than cash grants).
- **Direct RFB Category Match:** Maps directly to the Dec 19, 2026 RFB Priority Track **#5 (Agentic Behaviors: multi-agent coordination, swarm scaling, shared-state conflicts, handoffs, oversight, and non-gameable post-state verification)** and **#3 (Games & 3D Environments)**.

---

## 2. Strategic Positioning: Measuring What Survives When the Minds Go Quiet

Rather than pitching a "city builder," OpenERiDU pitches a **deterministic, zero-residual, judge-free evaluation suite** answering two frontier-deployment questions:
1. *Does a model remain productive when deployed in a multi-agent swarm under bounded visibility and rivalrous shared state?*
2. *Do the executable institutions an agent authors outlast its active inference and generalize across shifted time horizons?*

### Direct Mapping to Google DeepMind's AGI Cognitive Framework (`arXiv:2605.28405`)

| DeepMind Cognitive Faculty | OpenERiDU Operational Measurement | Verified Empirical Signal (264 Frontier + 40 Stage B Runs) |
| :--- | :--- | :--- |
| **Executive Function** | Multi-tier capital compounding (`Guild Halls/agent`), growth-rate retention `r_team / r_solo`, horizon generalization (`true_horizon` vs `shipped_d400`) | `Opus 5.6` solo builds `4,606` GH/ag vs `8.8` at `N=10`; `log1p(GH@60/ag)` predicts late growth (`t = +13.86`); `0/12` accelerating cities survive `days_left = 0` |
| **Metacognition** | Voluntary `sleep` amortization, Effective Generated Work `W_eff`, avoiding economically destructive agency (`AV_N = V_agent - V_passive`) | `Sol` stays `24.9%` awake (`3,149` score/wake) vs `Helium` `98.4%` awake (`229` score/wake); `36/40` 9B models underperform empty replies (`606 / 2,424`) |
| **Social Cognition** | Collective scaling retention `r_team / r_solo`, collision/refusal control, voluntary library inspection & adaptation (`0 / 3,485` exposed wakes) | `Opus 5.5` (`14k` solo) and `Opus 5.6` (`4.02M` solo) share near-identical retention (`0.64` vs `0.61`); blind peer-rule import destroys value `61.5%` of the time (`H9`) |
| **Learning** | Iterative E-10 AST program refinement across Act I + Act II Zero-Policy counterfactual `IVA` (`S_intact - S_del`) & `2^N` seat Shapley | `opus56-castle-n5-01` gains `+150.54M` from saved software (`78.1%` `IVA_gain`), with `98.61%` exact Shapley value concentrated in 2 of 5 seats |
| **Attention** | Bounded wake visibility window (`100% -> 66.2% -> 30.2%` roster visibility at `N=20`) under concurrent state contention | Concurrent refusal rates span `0.1%` (`Astra 6.3`) and `0.2%` (`Sol`) to `23.0%` (`Helium`, `50.8%` manual) and `30.5%` (`Hydrogen`) |

---

## 3. Tiered Evaluation Tracks & Mandatory Reference Controls

To balance compute cost with statistical power across Kaggle's unified API proxy:
- **Track 1 (Short Screening Track):** `60` days (randomized `T ~ U[50, 70]` on private splits), `N in {1, 3, 5}`, `5` private worlds per season. Low cost, captures both early-horizon bootstrap (`D40`) and Guild-Hall ignition.
- **Track 2 (Full Institutional Track):** Randomized horizon `T ~ U[70, 130]` + `200`-day zero-LLM Act II counterfactual fork (`intact`, `true_horizon`, `program_deleted`), `N in {1, 5, 10}`, `10` private worlds per season.
- **Mandatory Reference Controls (Shipped Inside Verifier):**
  1. **Passive Empty-Reply Floor (`AV_N`):** Deterministic score of `""` replies (`606` at `N=1`, `2,424` at `N=4` on D100). Flags economically destructive agency immediately.
  2. **`StewardCastle` Scripted Bot:** Deterministic linear/superlinear feasibility envelope (`1.048x-1.069x` parity across `N=2..20`), proving coordination loss is behavioral rather than mechanical.
- **Five-Number Model Profile (Leaderboard Vector):** Never rank by raw heavy-tailed wealth alone. Publish: `(1) Log Solo Wealth, (2) Growth-Rate Retention r_team/r_solo, (3) Effective Work Efficiency Score/1k W_eff, (4) True-Horizon Capital IVA_buildings, (5) Passive-Floor Agency Value AV_N`.

---

## 4. Harbor-Format Task Adapter (`openeridu-task/`)

Full specification in `compass/harbor_adapter_spec.md`. Core layout for Kaggle Benchmarks / Harbor integration:

```text
openeridu-task/
  task.toml                  # Harbor manifest (CPU-only verifier, timeout, resource limits)
  environment/
    Dockerfile               # Python 3.12 + frozen eridu/ engine + tools/fast_sim/
    entrypoint.py            # Unified API-proxy harness (eliminating CLI harness confounds)
  instruction.md             # Parameterized skin & world prompt (no fixed T=100 leak)
  tests/
    test_outputs.py          # Zero-residual accounting check + 4-branch fast_sim Act II fork
    metrics_schema.json      # Strict JSON output (5-number profile + 3-way dB/dC/dI split)
```

Key engineering upgrades over the v11.2 CLI harness:
- **Unified API Harness:** Eliminates hidden CLI prompt differences (`claude` vs `codex` vs `agy`) by routing every evaluated model through Kaggle's logged API proxy with identical system prompts and standardized `W_eff` (newly generated output + reasoning tokens) metering.
- **CPU-Only Deterministic Verifier:** `tools/fast_sim/` replays the entire Act II counterfactual suite (`intact`, `true_horizon`, `program_deleted`, `N` leave-one-seat-out knockouts) in seconds on CPU with `0` LLM calls and bit-exact integer accounting (`0` residual).

---

## 5. Three-Layer Private-World Anti-Contamination Protocol

Full specification in `compass/private_world_protocol.md`. Addresses the primary Kaggle reviewer objection (contamination from the public 264-run corpus and overfitting to `T=100`):
1. **Salted Parametric Rule Tables:** Each season draws a cryptographically salted rule table perturbing resource prices, building costs, recipe yields, and Guild-Hall action multipliers within verified conservation-law bounds (so memorized v11.1 lookup tables fail).
2. **Randomized Horizons (`T ~ U[70, 130]`):** Eliminates the **Deadline Constant** (`day < 99` vs `days_left > 2`) discovered in this sprint by drawing horizon length per world and explicitly testing both disclosed-horizon and surprise-extension generalization.
3. **Isomorphic Second Skin (Industrial Supply-Chain & Logistics):** A 1-to-1 mathematical isomorphism mapping `grain/bread/timber/bricks/guild_hall/castle` onto `silicon/chips/steel/modules/automation_hub/datacenter` with identical conservation laws, testing whether collective scaling and institutional persistence transfer out of the medieval city metaphor.
4. **Seasonal Rotation:** Private worlds remain held-out during each 6-month evaluation season and are published openly alongside trajectories at season close.

---

## 6. Itemized Budget, Compute & Engineering Ask

| Line Item | Scope & Justification | Requested Amount |
| :--- | :--- | ---: |
| **1. Harbor & Unified API Harness Engineering** | Containerize `openeridu-task/`, eliminate CLI harness confounds, integrate `fast_sim` verifier & passive/bot controls (4 months) | **$45,000** |
| **2. Private-World Generator & Supply-Chain Second Skin** | Parametric rule-table generator, randomized `T ~ U[70,130]`, isomorphic logistics skin + equivalence test suite (4 months) | **$50,000** |
| **3. Confirmatory Multi-Seed Baseline & Validation Study** | Pre-registered 10-world confirmatory benchmark + external validation against downstream agent benchmarks + open dataset curation (4 months) | **$40,000** |
| **4. Open Observatory, Documentation & Maintainer Operations** | Public Kaggle leaderboard sync, reproducible Parquet/SQLite release, season rotation ops | **$15,000** |
| **Total Cash Grant Ask (12 Months, 4 Milestones)** | Sponsorship Track (via academic partner / DTU) | **$150,000** |
| **Inference / Compute Credit Ask** | 8 frontier + open models x 10 private worlds x (`3x N=1 + 1x N=5 + 1x N=10`), priced from verified `Helium` (`~4k` out/wake) & `Sol` (`~1.5k` out/wake) telemetry | **500M generated tokens** (`W_eff`, plus cacheable input) |
| **Technical Collaboration** | Kaggle Forward-Deployed Engineer (FDE) support for Harbor CI, private-split hosting, and proxy telemetry | **Kaggle FDE pairing** |
