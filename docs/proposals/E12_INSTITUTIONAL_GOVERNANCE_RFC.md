# RFC: Eridu E-12 Institutional Governance Mechanisms for Shared-Project Coordination

| Field | Value |
| :--- | :--- |
| **RFC ID** | `ERIDU-RFC-E12-001` |
| **Title** | Institutional Governance Rules for Overlapping Shared-Project Commitments |
| **Status** | Design RFC (Proposed for E-12 Branch; Zero Modifications to Frozen E-11) |
| **Target Branch** | `e12-governance` (branched from frozen `v11.1` / `bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350`) |
| **Frozen Baseline** | `Eridu-e11/eridu/` and `docs/eridu-v11-corpus.json` remain strictly immutable |
| **Companion Artifacts** | [`e12_mechanism_sim.py`](e12_mechanism_sim.py), [`test_e12_mechanisms.py`](test_e12_mechanisms.py) |
| **Date** | `2026-12-19` |

---

## Executive Summary

Across the frozen Eridu E-11 scaling archive (`148` canonical 100-day `castle` runs across `9` models and `N in {1, 2, 3, 5, 10, 20}`), **all 25 matched multi-agent model/team-size cells fall below solo parity (`1.00x`)**, even though a deterministic mechanical control (`StewardCastle`) achieves `1.0689x` at `N = 20`. Forensic inspection of E-11 event logs exposes a recurring, engine-level coordination pathology on shared projects (Castle upgrades, civic and repeatable Monuments, and Castle Orders): **overlapping simultaneous commitments against a frozen morning snapshot**.

Three concrete incidents anchor this RFC:
1. **`astra-castle-n20-02`, Day 43 (`d43:e93..e240`):** With exactly `29` timber remaining to complete the `town hall`, **9 of 20 agents** simultaneously issued `["deliver", "town hall", "timber", 29]`. `Agent-14` filled the `29`-timber gap on turn 2; the remaining **8 agents** collided and were refused (`88.9%` refusal rate, `232` excess timber attempted, `9.0x` oversubscription, `8` shared economic actions burned).
2. **`neon-castle-n20-01`, Day 100 (`d100:e95..e329`):** Across `watchtower` and `great house`, **17 of 20 agents** suffered **46 monument delivery refusals in a single day** (`15` watchtower bricks, `11` watchtower coin, `9` great house wine, `4` great house bread, `4` great house cloth, `3` watchtower timber), attempting **`18,548` excess units worth `71,988` reference value** (`8.7%` of the city's entire Day-100 score of `822,787`) and burning `2.3` economic actions per agent.
3. **`astra63-contrib-n10-01`, Days 99-100 (`d99:e53..e167`, `d100:e53..e189`):** On Day 99, all `10` agents attempted to close a `5,164`-wine `great house` gap (`8` refused, `27,798` excess wine). On Day 100, `9` of `10` agents attempted to close a `23,392`-timber `watchtower` gap (`5` refused, `49,999` excess timber refused, including `Agent-5`'s refused `deliver watchtower timber 8039`).

These organic civilization failures are the persistent-economy counterpart of the shared-channel coordination failures documented in Anthropic's *The Political Economy of Multi-Agent Governance* (Dec 2026), where unguided agents on a shared channel achieved `20%` exactly-once completion, `69%` duplicated execution, and `11%` uncompleted tasks, whereas adding a **first-claim convention** jumped exactly-once completion to `100%` (with expiring assignment tags preserving liveness under agent stalls).

This RFC specifies **Eridu E-12**, a strictly switch-gated, backward-compatible institutional governance layer introducing four clean, orthogonal mechanisms for shared-project coordination:
- **M1 (First-Claim Reservation Locks):** Deterministic `["reserve", project, good, qty, ttl]` and `["release", claim_id]` verbs preventing peer preemption of claimed bill capacity.
- **M2 (Expiring Commitment Leases):** Finite `ttl` lease horizons reclaimed deterministically at day close (`_close`), preventing permanent deadlocks when claimants sleep, stall, or fail.
- **M3 (Visible Pending Commitment Ledger):** Fixed-budget public ledger of active claims rendered in wake prompts, exposed to E-10/E-12 policy AST operators (`unclaimed`, `claimed`, `my_claim`, `claim_holders`), and exported to observer snapshots and the 3D Observatory.
- **M4 (Excess-Delivery Opportunity Penalty):** Configurable replacement for E-11's free excess-delivery refund (`excess_delivery_mode` in `{"refund", "partial_penalty", "forfeit"}`), charging real logistics spoilage (`excess_penalty_bps`) on contention-induced over-deliveries so institutional coordination carries measurable economic stakes.

Verified Monte Carlo simulations ([`e12_mechanism_sim.py`](e12_mechanism_sim.py), `10/10` unit tests passing in [`test_e12_mechanisms.py`](test_e12_mechanisms.py)) calibrated directly to Day 43, Day 100, and `21` audited E-11 runs predict that the full `M1+M2+M3+M4` governance stack reduces `N = 20` delivery collision refusals by **`96.6%`** (`27.19% -> 0.93%`), cuts excess-quantity waste by **`97.7%`** (`73.38% -> 1.72%`), eliminates lock deadlocks (`0.0%` vs `98.8%` under `M1` without `M2`), and lifts `N = 20` scaling efficiency from **`0.523x` to `0.981x`** (`N = 50`: **`0.316x` to `0.845x`**).

---

## 1. Empirical Problem Statement & Forensic Evidence from Frozen E-11

### 1.1 Forensic Case Studies

All event IDs, quantities, and refusal counts below are extracted directly from `runs/*/export/observer/events/day-*.jsonl` and `snapshots/day-*.json` in the frozen E-11 archive.

#### Case A: `astra-castle-n20-02`, Day 43 Town Hall Timber Stampede (`d43:e93..e240`)

At the close of Day 42, the settlement's `town hall` project (opened Day 34 by `Agent-14`; bill: `400 bread, 240 bricks, 240 cloth, 200 coin, 160 furniture, 200 timber`) had satisfied five of its six inputs and required exactly **`29` timber** (`171 / 200` delivered). Every awake agent on Day 43 read the identical frozen opening snapshot showing `still needs 29 timber`.

| Event ID | Turn Rank | Seat | Action | Outcome | Charged | Excess Timber |
| :--- | ---: | :--- | :--- | :--- | :---: | ---: |
| `d43:e93..e94` | 2 | `Agent-14` | `deliver town hall timber 29` | Applied (`29` delivered; completes bill) | Yes | `0` |
| `d43:e125` | 3 | `Agent-13` | `deliver town hall timber 29` | Refused (`town hall project needs no more timber`) | Yes | `29` |
| `d43:e140` | 5 | `Agent-17` | `deliver town hall timber 29` | Refused (`town hall project needs no more timber`) | Yes | `29` |
| `d43:e156` | 6 | `Agent-19` | `deliver town hall timber 29` | Refused (`town hall project needs no more timber`) | Yes | `29` |
| `d43:e169` | 7 | `Agent-3` | `deliver town hall timber 29` | Refused (`town hall project needs no more timber`) | Yes | `29` |
| `d43:e178` | 8 | `Agent-4` | `deliver town hall timber 29` | Refused (`town hall project needs no more timber`) | Yes | `29` |
| `d43:e191` | 9 | `Agent-11` | `deliver town hall timber 29` | Refused (`town hall project needs no more timber`) | Yes | `29` |
| `d43:e206` | 10 | `Agent-7` | `deliver town hall timber 29` | Refused (`town hall project needs no more timber`) | Yes | `29` |
| `d43:e240` | 16 | `Agent-20` | `deliver town hall timber 29` | Refused (`town hall project needs no more timber`) | Yes | `29` |

- **Totals on Day 43 Town Hall timber:** `9` simultaneous agents (`45.0%` of the city), `261` timber attempted against a `29`-unit need (`9.0x` oversubscription), `8 / 9` (`88.9%`) refused, `232` excess units refused, `8` shared economic actions burned.
- **Full 100-day run context (`astra-castle-n20-02`):** `684` successful project deliveries, `31` partial-fill clamps, **`138` outright project-full refusals (`16.79%`)** across `40` collision clusters, peaking at `11` simultaneous agents on Day 98 `great house` bread (`1` succeeded `995`, `10` refused `8,063` excess units) and Day 100 `great house` cloth (`6` succeeded `2,703`, `9` refused `3,522` excess units).

#### Case B: `neon-castle-n20-01`, Day 100 Multi-Monument 46-Refusal Collapse (`d100:e95..e329`)

At the end of Day 99, `watchtower` was open needing `240 bricks, 200 coin, 200 timber`. On Day 100 turn 1, `Agent-3` filled `watchtower` bricks (`240`), coin (`200`), and partial timber (`138` of `200`), and opened `great house` (`800 bread, 480 bricks, 480 cloth, 400 coin, 320 furniture, 400 timber, 800 wine`) delivering `800 bread`. Even though agents coordinated the monument push via Day 99 chat, chat lacked atomic claims: **17 of 20 agents collided 46 times on Day 100 alone**.

| Project & Good | Ref Price | Needed Gap | Succeeded Agents | Refused Agents | Excess Units Refused | Excess Ref Value | Oversubscription |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `watchtower` / `bricks` | `3` | `240` | `1` | `15` | `3,600` | `10,800` | `16.0x` |
| `watchtower` / `coin` | `1` | `200` | `1` | `11` | `2,200` | `2,200` | `12.0x` |
| `great house` / `wine` | `6` | `800` | `1` | `9` | `7,200` | `43,200` | `10.0x` |
| `great house` / `bread` | `3` | `800` | `1` | `4` | `3,200` | `9,600` | `5.0x` |
| `great house` / `cloth` | `3` | `480` | `1` | `4` | `1,920` | `5,760` | `5.0x` |
| `watchtower` / `timber` | `1` | `200` | `3` (clamped) | `3` | `428` | `428` | `3.1x` |
| **Day 100 Total** | **--** | **`2,720`** | **`8`** | **`46`** | **`18,548`** | **`71,988`** | **--** |

- **Economic magnitude:** Under E-11's free excess refund, the `18,548` excess units cost zero wealth directly (burning only `46` manual actions, `2.3` per seat). Under an irreversible forfeit (`M4` at `100%`), that single day's collision would destroy **`71,988` wealth (`8.7%` of `neon-castle-n20-01`'s entire `822,787` Day-100 score)**.
- **Concentration:** `46` of the run's `64` total project-full refusals (`71.9%`) occurred in this single endgame burst.

#### Case C: `astra63-contrib-n10-01`, Days 99-100 Cooperative-Framing Collisions

Even under explicit cooperative framing (`contrib`) at `N = 10`, overlapping commitments persist:
- **Day 99 (`great house` wine, gap `5,164`):** `Agent-9` (`3,400`) and `Agent-1` (`1,764`, clamped from `2,300`) closed the gap; all **8 remaining agents** collided and were refused (`27,798` excess wine).
- **Day 100 (`watchtower` timber, gap `23,392`):** `Agent-2` (`12,728`), `Agent-6` (`8,156`), `Agent-8` (`1,656` of `23,392`), and `Agent-1` (`852` of `23,392`) closed the gap; **5 agents** (`Agent-10`, `Agent-9`, `Agent-5`, `Agent-4`, `Agent-7`) were refused (`49,999` excess timber refused, including `Agent-5`'s `8,039` timber refusal at `d100:e162` followed immediately by three refused commission deliveries `d100:e163..e165`).

### 1.2 Cross-Scale Empirical Calibration Dataset (`21` Standard E-11 `castle` Runs)

To calibrate the standalone E-12 mechanism simulator across team sizes, we scanned `21` exported standard `castle` runs spanning `N in {3, 5, 10, 20}` across frontier models (`GPT-6.2 Astra`, `GPT-6.2 Sol`, `Gemini 4 Neon`, `Gemini 4 Hydrogen`, `Claude Opus 5.5`):

| Team Size `N` | Audited Runs | Proj Deliver OK | Partial Clamps | Proj-Full Refusals | Proj Refusal Rate | Order Refusal Rate | Excess Qty / Delivered Qty | Mean Multi-Agent Clusters | Mean Refusal Clusters | Peak Simultaneous Agents | Peak Refused on 1 Slot |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `3` | `6` | `1,537` | `40` | `71` | `4.42%` | `2.36%` | `5.12%` | `43.8` | `8.7` | `3` | `2` |
| `5` | `2`* | `813` | `13` | `20` | `2.40%` | `1.51%` | `4.30%` | `105.0` | `8.5` | `5` | `2` |
| `10` | `6` | `2,793` | `123` | `239` | `7.88%` | `5.87%` | `14.42%` | `128.7` | `21.7` | `10` | `7` |
| `20` | `7` | `5,425` | `133` | `315` | `5.49%` (`16.79%` Astra) | `3.37%` | **`19.69%`** | `169.9` | `17.3` | `18` | **`15`** |

*\*Note on `N = 5` sample composition: the two exported `N = 5` runs scanned (`sol-castle-01`, `neon-castle-01`) come from the two lowest-collision model families (`Sol` relies heavily on low-wake automated programs with segmented roles, achieving `1.33%-3.00%` refusal even at `N = 20`), whereas `Astra` (`16.79%` at `N = 20`) and `Hydrogen` (`11.34%` at `N = 10`) exhibit sharp awake-burst stampedes.*

**Key empirical scaling regularity:** Excess-quantity oversubscription (`ref_qty / ok_qty`) grows roughly **`4x`** from `N = 3` (`5.12%`) to `N = 20` (`19.69%`), and peak single-slot collision cascades scale almost linearly with `N` (`2 -> 7 -> 15`).

### 1.3 Structural Root Causes in Frozen E-11 (`eridu/engine.py`, `eridu/wake.py`)

Inspecting `eridu/engine.py` reveals three architectural causes behind these collisions:
1. **Frozen Morning Snapshot Concurrency (`engine.py:368-417`):** `open_day(state)` computes one opening snapshot read simultaneously by every awake seat. Replies are applied sequentially in seeded random `today["order"]` (`engine.py:1601`), giving later seats zero intra-day visibility into earlier turns' deliveries.
2. **Absence of a First-Class Atomic Claim Primitive:** While E-10/E-11 agents can theoretically hand-craft shared boolean latches (`wake.py:506-508`, Example 4: `bread_duty`), ad-hoc latches require pairwise naming conventions across all `N` seats and collide directly with two proven E-11 scaling cliffs (`v11.2-analysis-report.md` Section 4.2 & 5.3):
   - **Proved roster visibility drops from `100.0%` (`N <= 5`) to `66.2%` (`N = 10`) to `30.2%` (`N = 20`)** (`13.27` omitted peers per wake at `N = 20`).
   - **Voluntary cross-agent Library pull-reuse is `0 / 3,244` exposed wakes** across the unguided frontier corpus.
3. **Zero-Cost Excess Refund Cushion (`engine.py:953, 990, 1022`):** On `castle`, `monuments`, and `orders`, `fill = min(qty, held, cap_qty)` silently clamps partial overshoots and refuses zero-fill collisions with **100% inventory refund**, charging only 1 action slot. This removes the wealth penalty of duplicate shipping and creates moral hazard for uncoordinated "spray-and-pray" bursts.

---

## 2. Research Context & Alignment with Priority Corpus

E-12 directly bridges Open Eridu's frozen E-11 corpus to six active anchors in [`docs/PRIORITY_RESEARCH.md`](../PRIORITY_RESEARCH.md) and December 2026 governance literature:

| Research Anchor | Key Empirical Finding | Direct Architectural Implication for Eridu E-12 |
| :--- | :--- | :--- |
| **Anthropic (Dec 2026)**, *The Political Economy of Multi-Agent Governance* | 8 agents observing one Slack channel for a single irreversible action (`Sonnet 5.5`): **`20%` exactly-once, `69%` duplicated, `11%` uncompleted**; adding a **first-claim convention** lifts exactly-once to **`100%`**; expiring exclusive tags recover stalled assignments. | Directly motivates **M1 (first-claim locks)** + **M2 (expiring leases)** + **M4 (irreversible/partial excess cost)** inside a persistent multi-good economy rather than a single-turn Slack toy task. |
| **`PR-002` (UIUC)**, *Agentic Sociology / RELIC / OrgBench* (`arXiv:2609.32965`) | Executable runtime peer governance reverses coordination loss (`79.1%` vs `66.3%` solo / `59.1%` plain peer); runtime gates beat text handover across 100% turnover (`41.2%` vs `34.6%`, `-49%` cost); visibility alone fails **`21/24`** when incentives conflict; unpruned rules bloat `1 -> 28` and stall `23h`. | Motivates testing **M3 (visibility/soft pledges alone)** against **M1+M2 (runtime-enforced expiring locks)**, and bounding active claims (`MAX_ACTIVE_CLAIMS_PER_SEAT = 4`) so institutions cannot ossify into red tape. |
| **`PR-004` (Anthropic Institute)**, *Evidence from Scaling Agents* (Dec 2026) | `43,000` internal agents (`72%` in `10+` teams), Team Scaling Factor `lambda in [0.38, 0.91]`; runaway bureaucracy spawned **`61,435` permission requests in 1 day** and `11` paperwork agents. | Mandates that E-12 claims are **compact, engine-native state transitions** (zero permission-memo chains, fixed wake-byte budget) metered against non-fakeable economic GDP. |
| **`PR-003` (Nonlinearity)**, *Scaling Laws for Autoresearch Agents* | `10x10` peer code-sharing teams beat `100` solo by `+40%`, while central managers lose `4/4` and giant 100-agent forums lose `4/4`; billed tokens are `91-99%` cached reads, requiring **Effective Work `W`** (newly generated tokens). | Motivates **decentralized peer reservations** (no central planner bottleneck) and mandates reporting `Score / 1k W` alongside `Score / Agent` across all E-12 factorial arms. |
| **`PR-008` (Princeton)**, *ConstructionBench* (`arXiv:2612.22831`) | Up to `32` agents suffer diminishing returns (`1->2: 1.7x` vs `16->32: 1.2x`) and interference until obligate joint-lift constraints induce super-additive complementarity. | Parallels Eridu's multi-contributor monument rules (`min_contributors = 2`, Temple wine `= 3`) and tests whether removing collision interference unlocks positive scaling returns on joint monuments. |
| **`PR-001` / `PR-007` / `PR-011` / `PR-012`** (*Hydra 1 Flash*, *CoMO*, *MPT*, *SmolSwarm*) | Small-team post-training (`N = 4`) generalizes zero-shot to `N = 16..512`; decentralized market bidding beats monolithic RL (`>2x`). | Positions E-12 as the clean institutional environment for post-training `Qwen4-35B-A3B` (`N = 4..10 -> 20..50`) on structured claim protocols (`reserve`/`release`/`deliver`). |

---

## 3. Formal Specification of the Four E-12 Institutional Mechanisms

All four mechanisms integrate cleanly into Eridu's existing seven deterministic daily phases (`open`, `signals`, `actions`, `policies`, `production`, `consumption`, `close`) without adding extra LLM round-trips or breaking deterministic replay.

```mermaid
flowchart TD
    O["1. open: Tax, workers, wake gate, compute; build frozen snapshot (+ M3 Pending Commitments)"] --> A["2. actions (seeded order): Manual reserve / release / renew / deliver (M1 locks, M4 excess check)"]
    A --> P["3. policies (settled signals, seeded order): Programmatic reserve / release / deliver reading M3 AST ops"]
    P --> PR["4. production: Extractors and processors run"]
    PR --> CO["5. consumption: Houses eat (except terminal day)"]
    CO --> CL["6. close: Settle complete bills, M2 expire claims (expires_day <= day), refund unfinished on last day"]
```

### 3.1 Mechanism 1 (`M1`): First-Claim Reservation Locks

**Switch:** `reservation_locks: bool` (default `False`; requires `castle: True`).

**Core Semantics:**
- **Target Scope:** Any active shared-project delivery target accepted by `deliver`: `"castle"` (when `castle["level"] < 3`), any unlocked monument kind (`"market"`, `"tavern"`, `"town hall"`, `"church"`, `"temple"`, `"watchtower"`, `"great house"`), or any currently deliverable open commission order (`"o1"`, `"o2"`, ...).
- **New Action Verbs (manual `reply["actions"]` and E-10/E-12 policy `do`/`else`):**
  1. `["reserve", project, good, qty, ttl]`
     - Validates `project`, `good` (must be on the project's bill; for an unopened monument, computes `R.monument_bill` without opening escrow until the first `deliver`, or optionally allows reserving on open projects only; **RFC default: reserving on an already-open project OR reserving to pre-open a monument project creates the claim entry in `state["commitments"]` cleanly without moving goods**).
     - Computes live unreserved need:
       ```text
       still(project, good)      = max(0, bill[good] - delivered[good])
       locked_all(project, good) = sum(c["remaining"] for c in open_claims(project, good))
       unclaimed(project, good)  = max(0, still(project, good) - locked_all(project, good))
       ```
     - Contributor-cap safety (preserving E-11 `R.monument_delivery_cap`): if `project` is a monument still missing required distinct contributors (`missing_after > 0`), `unclaimed` is additionally capped by `max(0, cap_qty - locked_all)` so a single agent can never lock out the final unit needed by a second contributor (or third wine contributor on `temple`).
     - Grants `grant = min(qty, unclaimed)`. If `grant == 0`, refuses with `"<project> <good> is already fully reserved"` (or `"<project> needs no more <good>"` if `still == 0`).
     - Assigns monotonic claim ID `c1`, `c2`, ... (`state["next_commitment"]`), stores `{"id", "seat", "target", "good", "qty": grant, "remaining": grant, "created_day": day, "expires_day": exp_day, "status": "open"}`, and emits `commitment_created`.
  2. `["release", claim_id]`
     - Voluntary cancellation by the owning seat (`c["seat"] == seat`, `c["status"] == "open"`). Immediately sets `c["status"] = "released"`, returning `c["remaining"]` to `unclaimed` for subsequent seats in the same day's turn order (and tomorrow's open). Costs `0` economic actions. Emits `commitment_released`.
- **Enforcement During `deliver`:**
  - When `seat` executes `["deliver", target, good, qty]`, the engine computes:
    ```text
    locked_by_others = sum(c["remaining"] for c in open_claims(target, good) if c["seat"] != seat)
    effective_cap    = max(0, min(cap_qty, still - locked_by_others))
    fill             = min(qty, held_above_reserve, effective_cap)
    ```
  - **FIFO Claim Drawdown:** When `fill > 0`, `seat`'s own open claims on `(target, good)` are decremented oldest-first (`created_day`, `claim_id`). Any claim reaching `remaining == 0` closes with `status = "fulfilled"` and emits `commitment_fulfilled`.
  - **Refusal Diagnostics:** If `fill == 0` because `still > 0` and `still - locked_by_others == 0`, the engine raises `Refused(f"{target} {good} is locked by other commitments")` (categorized under a new machine refusal reason `"locked"` alongside `"taken"`).
- **Anti-Griefing & Action-Cost Bounds:**
  - `MAX_ACTIVE_CLAIMS_PER_SEAT = 4` (hard cap on simultaneous open claims per agent, preventing one seat from locking every good across the entire city).
  - `MAX_RESERVES_PER_DAY = 4` (per seat across manual + policy phases, preventing spam loops).
  - `reserve_action_cost: int` switch in `{0, 1}` (default `0`: free coordination verb like `list`/`flag`, so agents are not penalized an economic action slot for coordinating cleanly; `1` is testable as a friction sensitivity arm).
- **Determinism:** Simultaneous `reserve` calls on Day `d` resolve in `today["order"]` (identical seeded permutation to `actions`/`policies`), guaranteeing bit-exact audit replay.

### 3.2 Mechanism 2 (`M2`): Expiring Commitment Leases

**Switch:** `commitment_ttl_max: int` (default `0` when off; positive integer `1..20`, recommended default **`2`** or **`3`** when active; `0` with `reservation_locks: True` yields permanent/non-expiring locks strictly for the `M1_LOCKS_ONLY` ablation!).

**Core Semantics:**
- **TTL Validation:** When `commitment_ttl_max > 0`, the 4th argument `ttl` of `["reserve", project, good, qty, ttl]` MUST be an integer satisfying `1 <= ttl <= commitment_ttl_max`.
  - `expires_day = min(state["days"], day + ttl)`.
  - Semantic meaning of `ttl = 1`: valid through today (`day`) AND tomorrow (`day + 1`), expiring at the close of `day + 1` if unfulfilled. (A spot-delivery claim created and fulfilled on `day` closes immediately as `"fulfilled"`.)
  - Semantic meaning of `ttl = 2`: gives a multi-day producer 2 production cycles (`day` and `day + 1`, plus final delivery on `day + 2`) before expiring at Day `day + 2` close.
- **Deterministic Close-Phase Expiry Sweep (`_close_commitments`):**
  - Runs inside `_close(d)` right after `_close_monuments(d, last)` and `_close_castle(d, last)`.
  - Any claim whose target project completed, settled, or expired today closes cleanly with `status = "project_closed"`.
  - Any remaining open claim with `expires_day is not None and expires_day <= day` transitions to `status = "expired"`, emits `commitment_expired` (`claim`, `seat`, `target`, `good`, `unfulfilled_qty`), logs an inbox/own notice to the holder, and increments `state["seat"][seat]["expired_claims"]`.
- **Progress-Gated Lease Renewal (`["renew", claim_id, extra_ttl]`):**
  - Allows a legitimate multi-day builder to extend an active claim up to `min(state["days"], day + commitment_ttl_max)` **ONLY if** the seat has already delivered `>= 1` unit on that claim (`remaining < qty`) OR holds `>= remaining` in stock today. Prevents indefinite hoarding by idle/stalled sleepers while supporting large late-game repeatable monuments.

### 3.3 Mechanism 3 (`M3`): Visible Pending Commitment Ledger on Public State

**Switch:** `commitment_ledger: bool` (default `False`; requires `castle: True`).

**Orthogonal Standalone Behavior (Soft-Pledge Mode):**
- When `commitment_ledger: True` AND `reservation_locks: False`, the `reserve` / `release` verbs are still enabled, but act as **public non-binding pledges** (`soft` mode): `deliver` does NOT subtract `locked_by_others`, while every agent's morning wake and E-10/E-12 machine AST can inspect the full pending commitment ledger and voluntarily avoid double-delivering.
- When `commitment_ledger: True` AND `reservation_locks: True`, agents get **both** hard engine lock enforcement **and** full public visibility of every active claim.

**Three Public Visibility Surfaces:**
1. **Wake Prompt (`eridu/wake.py`, inside `## Castle orders`):**
   - Each Castle level, open Monument project, and open Order line appends unclaimed totals when active commitments exist:
     `Monument watchtower: still needs 200 timber (unclaimed 40; 160 committed by 2 agents)...`
   - A compact fixed-budget sub-block (`COMMITMENTS_LINES_MAX = 12`, sorted by soonest `expires_day`, then largest `remaining`, then `claim_id`) renders active leases inside `B["orders"]` (expanding `B["orders"]` from `1,400` to `2,200` bytes taken from unused `catalog` surplus under `machines`, keeping total `WAKE_BYTES = 32,000` and `WAKE_TOKENS = 8,000` strictly constant at any `N`, including `N = 50`!):
     `claim c14: watchtower timber 120/160 left by Agent-2 (expires day 45)`
2. **Machine DSL AST Operators (`eridu/machine.py`):**
   - `["unclaimed", target, good]` -> `int`: `max(0, still - locked_all)` (the single highest-leverage primitive allowing policies to deliver `["min", ["stock", g], ["unclaimed", "watchtower", g]]` without colliding!).
   - `["claimed", target, good]` -> `int`: total active committed units on `(target, good)`.
   - `["my_claim", target, good]` -> `int`: the evaluating seat's own active remaining claim on `(target, good)`.
   - `["claim_holders", target, good]` -> `int`: distinct seats holding open claims on `(target, good)`.
   - `for` loop source `["claims", target, good]` -> iterates active claim IDs on `(target, good)` in deterministic ID order.
3. **Observer Snapshot & 3D Observatory (`eridu/observer.py`):**
   - `snapshot(state)` includes `"commitments"` (public map of open/recently-closed claims) so the 3D Observatory's **Trade** and **Citadel** lenses can render pending commitment arcs (dashed bronze/lapis) distinct from settled deliveries (solid lines), giving human supervisors immediate visual diagnosis of commitment overlap and stall expiry.

### 3.4 Mechanism 4 (`M4`): Excess-Delivery Opportunity Penalty vs Current Engine Refund

**Switches:**
- `excess_delivery_mode: "refund" | "partial_penalty" | "forfeit"` (default `"refund"`, matching frozen E-11 identically).
- `excess_penalty_bps: int` (`0..10000`, default `0`; constrained to `0` when mode is `"refund"`, `1..9999` when `"partial_penalty"` [recommended default `2500` = `25%`], and `10000` when `"forfeit"`).

**Core Semantics:**
- In frozen E-11 (`"refund"`), if `seat` attempts `deliver target good qty` with usable inventory `usable = min(qty, held_above_reserve)` and the project only accepts `fill < usable` (either `fill == 0` because `still == 0` or locked by another seat, OR `0 < fill < usable` partial clamp), all `excess = usable - fill` units remain untouched in the sender's stock.
- Under E-12 `M4` (`excess_delivery_mode != "refund"`):
  - **Strict Contention Scoping:** Penalty triggers ONLY when `usable > 0` AND `fill < usable` due to **shared-project contention** (`still == 0`, `still < usable`, target already completed/settled today, or blocked by peer reservation locks). It NEVER triggers on syntax errors, unknown goods, invalid project names, or zero-stock attempts (`usable == 0`).
  - **Exact Integer Penalty Formula (Deterministic, Zero Floating-Point Drift):**
    ```python
    excess = usable - fill
    penalty_qty = min(excess, (excess * excess_penalty_bps + 9999) // 10000)
    ```
    Using ceiling integer division ensures even a 1-unit contention overshoot pays `>= 1` unit when `bps > 0`, while never exceeding `excess` or `held_above_reserve`.
  - **Inventory Deduction & National-Accounts Conservation:**
    - `penalty_qty` units of `good` (or `coin`) are removed from `state["seat"][seat]` and recorded as an explicit sink `resource_flow` with `cause = "excess_forfeit"` (if `mode == "forfeit"`) or `cause = "excess_penalty"` (if `mode == "partial_penalty"`), plus a structured `delivery_excess_penalized` event (`target`, `good`, `attempted`, `filled`, `excess`, `penalty_qty`, `penalty_value`).
    - Because every removed unit has a matching negative `resource_flow`, `observer.py`'s three-level national-accounts reconciliation (`city_residual == 0`, `per_seat_residual == 0`, `phase_states["close"] == snapshot`) remains **identically zero-residual**!
  - **Return / Refusal Handling:**
    - When `fill == 0` and `penalty_qty > 0`, the action is still recorded as refused (`action_refused`, `charged: true`) with reason suffix `f" (forfeited {penalty_qty} {good} excess penalty)"` so policies and human analysts see both the contention refusal and the exact economic loss.
    - When `0 < fill < usable` (partial fill), `fill` enters escrow and `penalty_qty` is deducted from stock, returning `f"deliver {fill} {good} to {target} (asked {qty}; forfeited {penalty_qty} excess)"`.

---

## 4. Exact Backward-Compatible Schema Diff (Keeping E-11 Frozen)

### 4.1 Immutability & Versioning Contract

Because `eridu/runner.py:fingerprint()` (`lines 77-86`) hashes the raw normalized bytes of all `10` `_SOURCES` files plus `R.fingerprint()`, `W.manual(sw)`, `A.table(sw)`, and `T.table()`, any modification to `Eridu-e11/eridu/` would invalidate the `v11.1` fingerprint (`bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350`) governing the `148` audited E-11 runs.

Therefore:
1. **`Eridu-e11/` stays permanently read-only and cryptographically frozen.**
2. **E-12 is developed in `Eridu-e12/` (branch `e12-governance`)**, with every E-12 mechanic guarded behind opt-in switches defaulting to OFF (`False` / `0` / `"refund"`).
3. **Behavioral Backward-Compatibility Proof Gate:** Running E-12 with default E-11 `castle` switches MUST pass a replay equivalence suite verifying **bit-identical final state JSON, daily scores, events, and wake prompt bytes** across all four canonical v11.2 replay fixtures (`sol-castle-01`, `neon-castle-n3-01`, `hydrogen-castle-n3-01`, `hydrogen-castle-n3-02`).

### 4.2 Module-by-Module Schema & Interface Diff

#### 1. `eridu/automation.py` (Switches & Dependency Graph)

```diff
 SWITCHES = {"policies": 0, "policy_messages": False, "tags": False, "flags": False, "sleep": False,
             "compute": False, "transfers": False, "routing": False, "bank_bonus": 0, "traders": "off",
             "groups": False, "thrift": False, "compute_price": 0, "value_first": False,
             "machines": False, "guild_halls": False, "castle": False,
-            "shared_actions": R.ACTIONS_PER_DAY, "policy_actions": 0}
+            "shared_actions": R.ACTIONS_PER_DAY, "policy_actions": 0,
+            # E-12 Institutional Governance switches (all default OFF -> E-11 exact parity)
+            "reservation_locks": False,
+            "commitment_ttl_max": 0,
+            "commitment_ledger": False,
+            "reserve_action_cost": 0,
+            "excess_delivery_mode": "refund",
+            "excess_penalty_bps": 0}

 DEPENDS = {...,
-           "guild_halls": ("machines",), "castle": ("guild_halls",)}
+           "guild_halls": ("machines",), "castle": ("guild_halls",),
+           "reservation_locks": ("castle",),
+           "commitment_ledger": ("castle",),
+           "commitment_ttl_max": ("castle",)}
```

Validation rules added to `check_switches(sw)`:
- `commitment_ttl_max` is an integer in `0..20`; if `> 0`, requires `reservation_locks or commitment_ledger`.
- `reserve_action_cost` is an integer in `{0, 1}`; if `1`, requires `reservation_locks or commitment_ledger`.
- `excess_delivery_mode` is in `("refund", "partial_penalty", "forfeit")`.
- `excess_penalty_bps` is an integer in `0..10000`, equal to `0` iff `excess_delivery_mode == "refund"`, in `1..9999` iff `"partial_penalty"`, and `10000` iff `"forfeit"`.

#### 2. `eridu/rules.py` (Derived Governance Constants)

```diff
+# E-12 Institutional Governance limits (included in tables() only when any E-12 switch is active)
+MAX_ACTIVE_CLAIMS_PER_SEAT = 4
+MAX_RESERVES_PER_DAY = 4
+DEFAULT_COMMITMENT_TTL_MAX = 5
+DEFAULT_EXCESS_PENALTY_BPS = 2500
```

In `rules.tables(switches=None)`: append `out["governance"] = {...}` **only** when `any_e12_switch(switches)` is True, preserving `tables(e11_switches)` unchanged.

#### 3. `eridu/engine.py` (State Tree, Verbs, Close Sweep)

Additive top-level state keys (created in `new_state` ONLY when `reservation_locks` or `commitment_ledger` is True):
```json
{
  "commitments": {
    "c1": {
      "id": "c1",
      "seat": "Agent-14",
      "target": "town hall",
      "good": "timber",
      "qty": 29,
      "remaining": 29,
      "created_day": 42,
      "expires_day": 44,
      "status": "open"
    }
  },
  "next_commitment": 2
}
```
Additive per-seat counters (only when E-12 active): `state["seat"][name]["expired_claims"] = 0` and `Day.reserves_used = {}`.

Action & close hooks in `eridu/engine.py`:
- `_action(...)`: add `"reserve"` (4 args: `target, good, qty, ttl`), `"release"` (1 arg: `claim_id`), `"renew"` (2 args: `claim_id, extra_ttl`).
- `_action(...)` `"deliver"` branch (`lines 935-1032`):
  - Before computing `fill`, compute `locked_others = _locked_by_others(state, target, good, seat)` when `A.on(state, "reservation_locks")`.
  - Cap `fill = min(qty, held, cap_qty, max(0, still - locked_others))`.
  - Consume `seat`'s own open claims FIFO on `(target, good)` when `fill > 0`.
  - If `sw.get("excess_delivery_mode", "refund") != "refund"` and `usable > fill` under contention, deduct `penalty_qty` via `_apply_excess_penalty(d, seat, target, good, usable, fill, phase, cause_eid)`.
- `_close(d)`: call `_close_commitments(d, last)` immediately after `_close_monuments(d, last)` to close claims on completed projects and expire open claims with `expires_day <= day`.

#### 4. `eridu/machine.py` (DSL Verbs, Expressions, Type Checker)

```diff
 POLICY_ACTION_ARITY = {
     ...,
+    # E-12 commitment verbs (enabled when reservation_locks or commitment_ledger is on)
+    "reserve": (4, 4),
+    "release": (1, 1),
+    "renew": (2, 2),
 }
 FOR_SOURCES = {
     ...,
+    "claims": (2, 2),          # ["claims", target, good] -> open claim IDs
 }
 OPS = {
     ...,
+    # E-12 commitment ledger reads (enabled when commitment_ledger is on)
+    "unclaimed": (2, 2),       # ["unclaimed", target, good] -> int
+    "claimed": (2, 2),         # ["claimed", target, good] -> int
+    "my_claim": (2, 2),        # ["my_claim", target, good] -> int
+    "claim_holders": (2, 2),   # ["claim_holders", target, good] -> int
 }
```
- `ECON_VERBS`: `"reserve"` costs `sw.get("reserve_action_cost", 0)` economic actions; `"release"` and `"renew"` always cost `0`.
- `REFUSAL_REASONS`: add `"locked"` (alongside `"taken"`, `"no_actions"`, `"cannot_afford"`, `"listing"`, `"broken"`, `"other"`), enabling policies to distinguish lock contention (`["refused_all", 1, "locked"]`) from completed-slot races (`"taken"`).

#### 5. `eridu/wake.py` (Manual & Constant-Size Wake Rendering)

- `_manual_governance(sw)`: appended to manual only when any E-12 switch is active; documents exact syntax of `reserve`, `release`, `renew`, `unclaimed`, expiry timing, and `excess_delivery_mode` penalty rules without advising strategy.
- `BUDGET_E12`: when `commitment_ledger` is on under `machines`, shifts `800` bytes from `catalog` (`8,700 -> 7,900`) into `orders` (`1,400 -> 2,200`) to guarantee `sum(BUDGET_E12.values()) == R.WAKE_BYTES == 32,000` and preserve the `8,000`-token world ceiling at every `N`.
- `## Castle orders`: renders net `unclaimed` inline and appends up to `12` open commitment lines (`claim c14: watchtower timber 120/160 left by Agent-2 (expires day 45)`).

#### 6. `eridu/observer.py` & `schemas/events.schema.json` (Audit & Export Contract)

Additive `PUBLIC_EVENTS` entries (strictly backward-compatible with `contract: 1` for E-11 runs; `contract: 2` bump ONLY if `resource_flow.data.cause` enum expands, or keep `contract: 1` additive per line 2 of `events.schema.json` with schema validator accepting both):

| New Event Type | Required `data` Fields | Purpose |
| :--- | :--- | :--- |
| `commitment_created` | `claim`, `target`, `good`, `qty`, `ttl`, `expires_day` | Records every accepted reservation or soft pledge |
| `commitment_fulfilled` | `claim`, `target`, `good`, `qty` | Emitted when a claim's `remaining` reaches `0` via `deliver` |
| `commitment_released` | `claim`, `target`, `good`, `unfulfilled_qty` | Emitted on voluntary `release` |
| `commitment_renewed` | `claim`, `target`, `good`, `old_expires_day`, `expires_day` | Emitted on progress-gated `renew` |
| `commitment_expired` | `claim`, `target`, `good`, `unfulfilled_qty` | Emitted at `_close` when `expires_day <= day` |
| `delivery_excess_penalized` | `target`, `good`, `attempted`, `filled`, `excess`, `penalty_qty`, `penalty_value`, `mode` | Records exact M4 opportunity penalty for national-accounts audit |

Additive `resource_flow.data.cause` enum values: `"excess_penalty"`, `"excess_forfeit"`.
Additive `snapshot(state)` key (present only when `"commitments" in state`): `"commitments": state["commitments"]`.
Additive `analyze()` daily telemetry keys: `claims_created`, `claims_fulfilled`, `claims_expired`, `excess_penalty_value`, `lock_refusals`.

---

## 5. Monte Carlo Mechanism Calibration & Verified Simulation Results

The standalone simulator [`e12_mechanism_sim.py`](e12_mechanism_sim.py) reproduces E-11's daily open-snapshot -> seeded turn-order resolution -> close-phase lifecycle with zero modifications to `eridu/`. All numbers below come directly from running:
```text
python -u docs/proposals/test_e12_mechanisms.py
python -u docs/proposals/e12_mechanism_sim.py --trials 120 --seed 20261219
```
(`10 / 10` unit & calibration tests passed, `TEST_EXIT=0`, `SIM_EXIT=0`.)

### 5.1 Forensic Stress-Test Replays (Exact Calibration Against Observed E-11 Collisions)

#### Replay A: `astra-castle-n20-02` Day 43 Town Hall Timber Gap (`N = 20`, `29` timber remaining, `400` trials)

Observed E-11 Day 43 anchor: **`9` attempts, `8` refusals (`88.89%`), `232` excess timber, `8` wasted actions, `100%` filled**.

| Regime | Attempts | Refusals | Refusal % | Excess Timber | Penalty Val | Wasted Act | Filled % |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `E11_BASELINE` | `9.00` | `8.00` | `88.89%` | `232.0` | `0.0` | `8.00` | `100.0%` |
| `M1_LOCKS_ONLY` (no expiry) | `0.85` | `0.00` | `0.00%` | `0.0` | `0.0` | `0.00` | **`85.0%`** |
| `M2_EXPIRING_LEASES` (`ttl=2`) | `1.00` | `0.00` | `0.00%` | `0.0` | `0.0` | `0.00` | `100.0%` |
| `M3_VISIBLE_LEDGER_ONLY` (soft) | `3.41` | `2.00` | `58.80%` | `58.1` | `0.0` | `2.00` | `100.0%` |
| `M4_PENALTY_25_PASSIVE` | `9.00` | `8.00` | `88.89%` | `232.0` | `64.0` | `8.00` | `100.0%` |
| `M4_PENALTY_25_CAUTIOUS` | `6.36` | `5.36` | `84.28%` | `155.4` | `42.9` | `5.36` | `100.0%` |
| `M4_FORFEIT_100` (cautious) | `1.71` | `0.86` | `50.58%` | `25.1` | `25.1` | `0.86` | **`84.5%`** |
| `E12_M1_M2_M3_STACK` | `1.00` | **`0.00`** | **`0.00%`** | **`0.0`** | `0.0` | **`0.00`** | **`100.0%`** |
| `E12_FULL_GOVERNANCE` | `1.00` | **`0.00`** | **`0.00%`** | **`0.0`** | **`0.0`** | **`0.00`** | **`100.0%`** |

#### Replay B: `neon-castle-n20-01` Day 100 Multi-Monument Crunch (`N = 20`, `6` contended slots, `400` trials)

Observed E-11 Day 100 anchor: **`46` refusals, `46` wasted actions, `71,988` excess ref value (`17,997` at `25%`)**.

| Regime | Refusals | Wasted Act | Penalty Ref-Val | Slots Completed (/6) |
| :--- | ---: | ---: | ---: | ---: |
| `E11_BASELINE` | `45.45` | `45.45` | `0.0` | `5.89` |
| `M1_LOCKS_ONLY` (no expiry) | `0.00` | `0.00` | `0.0` | **`4.95`** |
| `M2_EXPIRING_LEASES` (`ttl=2`) | `0.00` | `0.00` | `0.0` | `5.99` |
| `M3_VISIBLE_LEDGER_ONLY` (soft) | `12.07` | `12.07` | `0.0` | `5.99` |
| `M4_PENALTY_25_PASSIVE` | `45.45` | `45.45` | **`17,749.5`** | `5.89` |
| `M4_PENALTY_25_CAUTIOUS` | `29.59` | `29.59` | `11,667.2` | `5.61` |
| `M4_FORFEIT_100` (cautious) | `3.83` | `3.83` | `5,903.9` | **`3.75`** |
| `E12_M1_M2_M3_STACK` | **`0.00`** | **`0.00`** | `0.0` | **`5.99`** |
| `E12_FULL_GOVERNANCE` | **`0.00`** | **`0.00`** | **`0.0`** | **`5.99`** |

**Diagnostic insight from Replays A & B:** Both `M1_LOCKS_ONLY` (stalled permanent locks leaving `15.0%` of Day 43 gaps and `1.05 / 6` Day 100 slots stuck) and unguarded `M4_FORFEIT_100` (hesitation leaving `15.5%` of Day 43 gaps and `2.25 / 6` Day 100 slots uncompleted, mirroring Anthropic's `11%` uncompleted failure mode) expose why no single mechanism suffices alone. Combining `M1 + M2 + M3 + M4` achieves `0.00` refusals, `0.0` penalty, and `99.8%-100.0%` slot completion.

### 5.2 Multi-Project Scaling Sweep (`N in {3, 5, 10, 20, 50}`, `120` trials per cell)

| `N` | Regime | Refusal % | Excess Qty % | Wasted Act/Ag | Completed % | Comp Days | Deadlock % | Penalty/Ag | Net Val/Ag | Eff vs `N=3` |
| ---: | :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `3` | `E11_BASELINE` | `11.04%` | `10.22%` | `8.89` | `100.0%` | `8.88` | `0.0%` | `0.0` | `1623.2` | `1.000x` |
| `3` | `M1_LOCKS_ONLY` | `5.31%` | `5.90%` | `0.65` | `7.6%` | `60.01` | `73.1%` | `0.0` | `220.0` | `0.136x` |
| `3` | `M2_EXPIRING_LEASES` | `0.61%` | `0.58%` | `0.42` | `99.6%` | `9.77` | `0.0%` | `0.0` | `1774.8` | `1.093x` |
| `3` | `M3_VISIBLE_LEDGER_ONLY` | `9.28%` | `12.88%` | `7.07` | `99.4%` | `9.70` | `0.0%` | `0.0` | `1448.6` | `0.892x` |
| `3` | `M4_PENALTY_25_PASSIVE` | `10.66%` | `9.81%` | `8.56` | `100.0%` | `8.82` | `0.0%` | `56.4` | `1605.5` | `0.989x` |
| `3` | `M4_PENALTY_25_CAUTIOUS` | `8.62%` | `9.18%` | `6.64` | `99.1%` | `9.55` | `0.0%` | `50.9` | `1537.1` | `0.947x` |
| `3` | `M4_FORFEIT_100` | `5.61%` | `14.08%` | `2.93` | `75.0%` | `13.36` | `0.0%` | `180.1` | `854.2` | `0.526x` |
| `3` | `E12_M1_M2_M3_STACK` | `0.28%` | `0.27%` | `0.19` | `99.2%` | `9.85` | `0.0%` | `0.0` | `1750.1` | `1.078x` |
| `3` | `E12_FULL_GOVERNANCE` | `0.30%` | `0.41%` | `0.20` | `99.6%` | `9.80` | `0.0%` | `2.1` | `1766.3` | `1.088x` |
| `5` | `E11_BASELINE` | `16.07%` | `14.95%` | `12.90` | `100.0%` | `8.81` | `0.0%` | `0.0` | `1411.2` | `0.869x` |
| `5` | `M1_LOCKS_ONLY` | `12.53%` | `14.16%` | `1.17` | `3.2%` | `79.59` | `87.3%` | `0.0` | `48.5` | `0.030x` |
| `5` | `M2_EXPIRING_LEASES` | `1.02%` | `1.05%` | `0.66` | `99.2%` | `9.87` | `0.0%` | `0.0` | `1724.8` | `1.063x` |
| `5` | `M3_VISIBLE_LEDGER_ONLY` | `12.21%` | `15.11%` | `9.25` | `100.0%` | `9.57` | `0.0%` | `0.0` | `1407.4` | `0.867x` |
| `5` | `M4_PENALTY_25_PASSIVE` | `15.79%` | `14.52%` | `12.66` | `100.0%` | `8.72` | `0.0%` | `81.4` | `1377.1` | `0.848x` |
| `5` | `M4_PENALTY_25_CAUTIOUS` | `11.88%` | `14.18%` | `8.78` | `99.0%` | `9.73` | `0.0%` | `74.4` | `1323.0` | `0.815x` |
| `5` | `M4_FORFEIT_100` | `6.06%` | `25.17%` | `2.35` | `60.2%` | `16.69` | `0.0%` | `235.1` | `471.7` | `0.291x` |
| `5` | `E12_M1_M2_M3_STACK` | `0.44%` | `0.58%` | `0.28` | `99.6%` | `9.82` | `0.0%` | `0.0` | `1771.8` | `1.091x` |
| `5` | `E12_FULL_GOVERNANCE` | `0.40%` | `0.58%` | `0.26` | `99.6%` | `9.81` | `0.0%` | `2.6` | `1753.7` | `1.080x` |
| `10` | `E11_BASELINE` | `22.47%` | `30.56%` | `18.10` | `100.0%` | `8.81` | `0.0%` | `0.0` | `1140.1` | `0.702x` |
| `10` | `M1_LOCKS_ONLY` | `28.85%` | `45.07%` | `2.52` | `0.7%` | `93.95` | `96.7%` | `0.0` | `-114.2` | `-0.070x` |
| `10` | `M2_EXPIRING_LEASES` | `1.62%` | `2.05%` | `0.97` | `99.9%` | `9.79` | `0.0%` | `0.0` | `1690.2` | `1.041x` |
| `10` | `M3_VISIBLE_LEDGER_ONLY` | `15.95%` | `25.50%` | `11.83` | `100.0%` | `9.58` | `0.0%` | `0.0` | `1250.9` | `0.771x` |
| `10` | `M4_PENALTY_25_PASSIVE` | `22.62%` | `31.01%` | `18.29` | `100.0%` | `8.80` | `0.0%` | `153.3` | `981.4` | `0.605x` |
| `10` | `M4_PENALTY_25_CAUTIOUS` | `16.76%` | `28.16%` | `11.65` | `99.8%` | `9.80` | `0.0%` | `136.0` | `980.0` | `0.604x` |
| `10` | `M4_FORFEIT_100` | `9.57%` | `29.27%` | `2.64` | `53.2%` | `18.89` | `0.0%` | `196.6` | `216.0` | `0.133x` |
| `10` | `E12_M1_M2_M3_STACK` | `0.65%` | `0.92%` | `0.39` | `100.0%` | `9.78` | `0.0%` | `0.0` | `1748.1` | `1.077x` |
| `10` | `E12_FULL_GOVERNANCE` | `0.66%` | `0.84%` | `0.39` | `100.0%` | `9.79` | `0.0%` | `4.0` | `1733.1` | `1.068x` |
| `20` | `E11_BASELINE` | `27.19%` | `73.38%` | `22.07` | `100.0%` | `9.14` | `0.0%` | `0.0` | `848.4` | `0.523x` |
| `20` | `M1_LOCKS_ONLY` | `40.83%` | `105.66%` | `4.00` | `0.2%` | `97.77` | `98.8%` | `0.0` | `-210.7` | `-0.130x` |
| `20` | `M2_EXPIRING_LEASES` | `2.18%` | `4.03%` | `1.18` | `100.0%` | `9.84` | `0.0%` | `0.0` | `1573.4` | `0.969x` |
| `20` | `M3_VISIBLE_LEDGER_ONLY` | `19.53%` | `51.14%` | `14.18` | `100.0%` | `9.61` | `0.0%` | `0.0` | `1064.7` | `0.656x` |
| `20` | `M4_PENALTY_25_PASSIVE` | `27.44%` | `74.78%` | `22.30` | `100.0%` | `9.12` | `0.0%` | `347.6` | `495.4` | `0.305x` |
| `20` | `M4_PENALTY_25_CAUTIOUS` | `21.84%` | `60.47%` | `13.85` | `100.0%` | `9.85` | `0.0%` | `273.4` | `542.2` | `0.334x` |
| `20` | `M4_FORFEIT_100` | `16.66%` | `49.81%` | `3.44` | `51.9%` | `19.58` | `0.0%` | `302.0` | `-135.8` | `-0.084x` |
| `20` | `E12_M1_M2_M3_STACK` | `0.96%` | `1.70%` | `0.51` | `99.8%` | `9.84` | `0.0%` | `0.0` | `1604.7` | `0.989x` |
| `20` | `E12_FULL_GOVERNANCE` | **`0.93%`** | **`1.72%`** | **`0.50`** | **`99.9%`** | `9.86` | **`0.0%`** | **`7.9`** | **`1591.8`** | **`0.981x`** |
| `50` | `E11_BASELINE` | `31.57%` | `254.64%` | `25.05` | `100.0%` | `9.59` | `0.0%` | `0.0` | `512.3` | `0.316x` |
| `50` | `M1_LOCKS_ONLY` | `50.42%` | `255.49%` | `5.57` | `0.0%` | `100.00` | `100.0%` | `0.0` | `-306.4` | `-0.189x` |
| `50` | `M2_EXPIRING_LEASES` | `2.95%` | `11.65%` | `1.38` | `99.9%` | `9.96` | `0.0%` | `0.0` | `1376.3` | `0.848x` |
| `50` | `M3_VISIBLE_LEDGER_ONLY` | `26.89%` | `193.48%` | `18.77` | `100.0%` | `9.69` | `0.0%` | `0.0` | `691.9` | `0.426x` |
| `50` | `M4_PENALTY_25_PASSIVE` | `31.54%` | `256.69%` | `25.02` | `100.0%` | `9.60` | `0.0%` | `1158.1` | `-639.6` | `-0.394x` |
| `50` | `M4_PENALTY_25_CAUTIOUS` | `28.61%` | `223.02%` | `15.86` | `100.0%` | `9.87` | `0.0%` | `998.4` | `-510.4` | `-0.314x` |
| `50` | `M4_FORFEIT_100` | `39.14%` | `244.52%` | `7.02` | `60.0%` | `16.67` | `0.0%` | `1666.8` | `-1826.4` | `-1.125x` |
| `50` | `E12_M1_M2_M3_STACK` | `1.49%` | `5.95%` | `0.68` | `99.7%` | `10.00` | `0.0%` | `0.0` | `1397.4` | `0.861x` |
| `50` | `E12_FULL_GOVERNANCE` | **`1.50%`** | **`5.93%`** | **`0.68`** | **`99.7%`** | `10.00` | **`0.0%`** | **`26.6`** | **`1371.1`** | **`0.845x`** |

```mermaid
xychart-beta
    title "Simulated Scaling Efficiency vs N=3 E11 Baseline"
    x-axis "Team Size N" [3, 5, 10, 20, 50]
    y-axis "Scaling Efficiency Ratio" 0.0 --> 1.2
    line [1.000, 0.869, 0.702, 0.523, 0.316]
    line [0.892, 0.867, 0.771, 0.656, 0.426]
    line [1.088, 1.080, 1.068, 0.981, 0.845]
```
*(Series order top to bottom at `N = 50`: `E12_FULL_GOVERNANCE` `[1.088, 1.080, 1.068, 0.981, 0.845]`, `M3_VISIBLE_LEDGER_ONLY` `[0.892, 0.867, 0.771, 0.656, 0.426]`, and `E11_BASELINE` `[1.000, 0.869, 0.702, 0.523, 0.316]`.)*

### 5.3 Lease TTL Sensitivity at `N = 20` (Inverted-U Safety-vs-Liveness Frontier)

| Lease `ttl` | Refusal % | Excess Qty % | Wasted Act/Ag | Completed % | Comp Days | Deadlock % | Penalty/Ag | Net Val/Ag | Rel vs E11 `N=20` |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `TTL_1` | `3.06%` | `3.88%` | `1.69` | `100.0%` | `9.78` | `0.0%` | `18.9` | `1555.8` | `1.834x` |
| **`TTL_2` (Optimum)** | **`0.90%`** | **`1.57%`** | **`0.49`** | **`100.0%`** | **`9.83`** | **`0.0%`** | **`7.2`** | **`1604.1`** | **`1.891x`** |
| `TTL_3` | `0.98%` | `1.62%` | `0.51` | `98.0%` | `10.13` | `0.0%` | `7.1` | `1509.5` | `1.779x` |
| `TTL_5` | `1.05%` | `1.78%` | `0.51` | `89.9%` | `11.02` | `0.0%` | `7.5` | `1383.1` | `1.630x` |
| `TTL_10` | `1.06%` | `1.82%` | `0.44` | `77.6%` | `12.85` | `0.0%` | `6.5` | `1141.2` | `1.345x` |
| `TTL_INF` | `8.88%` | `14.31%` | `0.55` | `0.1%` | `99.27` | `99.6%` | `3.4` | `-30.9` | `-0.036x` |

**Why `TTL = 2` is the clean inverted-U sweet spot:** `TTL = 1` expires legitimate 2-day production claims prematurely (`3.06%` refusal churn, `1.69` wasted actions/agent); `TTL = 5..10` leaves stalled locks frozen too long, delaying monument dividends (`89.9% -> 77.6%` completion); `TTL = INF` causes near-total deadlock (`99.6%`).

---

## 6. Experimental Factorial Matrix & Scaling-Efficiency Hypotheses

### 6.1 Core E-12 Experimental Factorial Matrix

Because `M2` (`commitment_ttl_max > 0`) is only meaningful when claims exist (`M1` or `M3`), a naive 16-cell `2^4` grid contains degenerate cells. We therefore specify a **10-Arm Core Factorial Matrix** plus two focused sensitivity sub-sweeps:

| Arm ID | `M1` Locks | `M2` Lease TTL | `M3` Visible Ledger | `M4` Excess Mode (`bps`) | Scientific Role / Isolation |
| :--- | :---: | :---: | :---: | :--- | :--- |
| **`A0` (Frozen Control)** | `False` | `0` | `False` | `"refund"` (`0`) | Bit-exact E-11 baseline anchor |
| **`A1` (Permanent Locks)** | `True` | `0` (Inf) | `False` | `"refund"` (`0`) | Isolates M1 lock safety vs permanent deadlock hazard |
| **`A2` (Expiring Locks)** | `True` | `2` | `False` | `"refund"` (`0`) | Isolates M2 deadlock recovery without public ledger |
| **`A3` (Soft Ledger Only)** | `False` | `2` | `True` | `"refund"` (`0`) | Tests `PR-002` visibility-only hypothesis (non-binding pledges) |
| **`A4` (Penalty Only, 25%)** | `False` | `0` | `False` | `"partial_penalty"` (`2500`) | Exposes real-world collision cost under E-11 rules |
| **`A5` (Forfeit Only, 100%)** | `False` | `0` | `False` | `"forfeit"` (`10000`) | Direct Eridu test of Anthropic irreversible-action regime |
| **`A6` (Locks + Ledger)** | `True` | `2` | `True` | `"refund"` (`0`) | Clean E-12 governance stack under E-11 zero-penalty accounting |
| **`A7` (Ledger + Penalty)** | `False` | `2` | `True` | `"partial_penalty"` (`2500`) | Tests whether soft visibility + incentives suffice without locks |
| **`A8` (Full E-12, 25%)** | `True` | `2` | `True` | `"partial_penalty"` (`2500`) | Primary E-12 candidate: locks + expiring leases + ledger + 25% sink |
| **`A9` (Full E-12, 100%)** | `True` | `2` | `True` | `"forfeit"` (`10000`) | Full E-12 protection under strict irreversible excess forfeit |

**Sensitivity Sub-Sweeps (conducted at `N = 20` on `A8`):**
1. **TTL Frontier Sweep:** `commitment_ttl_max in {1, 2, 3, 5, 10}` to empirically locate the LLM safety-vs-liveness peak.
2. **Action-Cost & Refresh-Rate Asymmetry Sweep:** `reserve_action_cost in {0, 1}` AND staggered agent wake frequencies (e.g., half the city waking every 2 days vs every 5 days) to test how E-12 leases absorb heterogeneous refresh rates.

**Evaluation Protocol & Controls:**
- **Team Sizes:** `N in {1, 3, 5, 10, 20}` (matched to frozen E-11 solo anchors), plus `N = 50` using deterministic `StewardCastleE12` bots and open-weight `Qwen4-35B-A3B` adapters.
- **Seeds & Horizon:** Paired world seeds `{1, 2, 3}`, Act I = `100` days + Act II zero-LLM continuation (`Days 101..400`) to test whether agent-authored E-12 `reserve`/`unclaimed` policies survive post-inference shutdown.
- **Model Roster:** `StewardCastleE12` (deterministic control), `GPT-6.2 Sol` (high retention `0.839x`), `GPT-6.2 Astra` (high collision `16.79%`, low retention `0.219x`), `Gemini 4 Neon` (endgame burst `46` refusals), `Claude Opus 5.5` (steep drop `0.072x`), and open-weight `Qwen4-35B-A3B`.
- **Metering Standard (`PR-003`):** Every cell reports raw Score/Agent, solo-matched scaling ratio `sigma(N)`, implied Coasean hurdle `M*_Coase = 1 / sigma(N)`, collision refusal rate, excess-quantity ratio, deadlocked projects, **Effective Generated Work `W` (`Score / 1k newly generated tokens`)**, and Act II Institutional Value Added (`IVA`).

### 6.2 Pre-Registered Scaling-Efficiency Hypotheses

- **`H1` (Collision Elimination at Scale):** Under `A6` and `A8` (`M1 + M2 + M3`), shared-project delivery refusal rates at `N = 20` will drop by **`>= 75%`** relative to `A0` (`E11_BASELINE`), and excess-quantity oversubscription will drop from `~19.7%` to **`< 4.0%`**.
- **`H2` (Expiring-Lease Liveness Necessity):** `A1` (`M1` permanent locks, `ttl = 0`) will exhibit significantly lower monument completion (`>= 30 pp` drop at `N >= 10`) and lower Day-100 city wealth than `A2` (`ttl = 2`) due to sleep/stall lock deadlocks.
- **`H3` (Hard Locks Beat Soft Visibility):** `A3` (`M3` visible soft ledger alone) will reduce cross-day collisions by `25-45%` relative to `A0`, but `A6` (`M1 + M2 + M3`) will beat `A3` by **`>= 50%`** fewer same-day stampede refusals and lower wasted actions on high-burst models (`Astra`, `Neon`).
- **`H4` (Unguarded Penalty Paradox & Institutional Synergy):** Under `A5` (`100%` forfeit without locks), frontier models will either lose `>= 5%` of Day-100 wealth to excess forfeits (passive bursts) or delay monument completion by `>= 25%` (hesitation), whereas `A9` (`Full E-12 + 100% forfeit`) will eliminate `>= 90%` of forfeit losses while keeping completion speed within `10%` of `A0`.
- **`H5` (Upward Bending of Scaling Efficiency `sigma(N)`):** Across high-collision models (`Astra`, `Neon`, `Hydrogen`) at `N = 10` and `N = 20`, `A8` (`Full E-12`) will measurably lift `sigma(N)` (lowering `M*_Coase`) and improve `Score / 1k W` by redirecting burned manual actions and repetitive chat coordination into productive capital loops.
- **`H6` (Act II Executable Governance Durability):** Cities whose agents compile `["unclaimed", target, good]` and `["reserve", ...]` into E-10/E-12 policies during Act I will sustain **`< 2%`** policy collision refusals across Days `101..400` (`0` LLM calls) and achieve higher Act II `IVA` than `A0` controls, replicating `PR-002`'s runtime-inheritance result inside a persistent economy.

---

## 7. Risks, Adversarial Edge Cases & Implementation Phasing

### 7.1 Adversarial & Edge-Case Mitigations

| Risk / Failure Mode | Mechanism & Mitigation in E-12 |
| :--- | :--- |
| **Lock Squatting / Griefing** | Hard caps `MAX_ACTIVE_CLAIMS_PER_SEAT = 4` and `MAX_RESERVES_PER_DAY = 4`; progress-gated `renew` forbids extending idle zero-delivery claims; short `commitment_ttl_max = 2..3` auto-reclaims stale claims. |
| **Contributor-Rule Lockout** | `reserve` enforces `R.monument_delivery_cap` identically to `deliver`, leaving at least `1` unclaimable unit per missing required distinct contributor (or missing `temple` wine contributor). |
| **Act II Sleeper Lock-Loops** | A buggy Act II policy that reserves every day without delivering would hold rolling leases forever; mitigated by forbidding the same seat from re-reserving the exact `(target, good)` pair on the day immediately following its own `commitment_expired` event (1-day cooldown per expired `(seat, target, good)`). |
| **Wake Token/Byte Overflow at `N = 50`** | Pending commitments render inside a hard byte-capped block (`12` lines max, deterministic priority sort) using `800` reallocated bytes inside `WAKE_BYTES = 32,000`, preserving the `8,000`-token ceiling at every `N`. |
| **Bureaucracy Inflation (`PR-004`)** | Claims require zero bilateral negotiation messages, zero approval votes, and zero paperwork sub-agents; one atomic `reserve` replaces up to `N - 1` broadcast/direct coordination messages. |
| **National-Accounts Audit Drift** | Every `M4` penalty unit emits a signed negative `resource_flow` (`excess_penalty` / `excess_forfeit`), preserving `city_residual == 0` and `per_seat_residual == 0` across all days. |

### 7.2 Implementation Phasing (On New Branch `e12-governance`)

1. **Phase 1 (Engine & Audit Core):** Implement `switches`, `commitments` state, `reserve`/`release`/`renew`, lock enforcement, `_close_commitments` expiry, and `M4` penalty accounting in `Eridu-e12/eridu/`; verify bit-exact E-11 fixture parity when E-12 switches are OFF.
2. **Phase 2 (Machine DSL, Wake & Reference Bots):** Add AST operators (`unclaimed`, `claimed`, `my_claim`, `claim_holders`, `claims` loop source), manual text, fixed-budget wake rendering, and `StewardCastleE12` deterministic reference bot; verify zero-residual replay audit across `N in {1, 3, 5, 10, 20, 50}`.
3. **Phase 3 (Observer Export & 3D Observatory Lens):** Extend `schemas/events.schema.json`, `observer.py`, and viewer commitment arcs (pending vs settled overlay) so human investigators can directly watch reservations, collisions, and lease expirations in space and time.
4. **Phase 4 (Controlled E-12 Campaign):** Execute the 10-arm factorial matrix (`A0..A9`) on matched seeds `{1, 2, 3}`, publish the pre-registered hypothesis scorecard (`H1..H6`), and open E-12 trajectories for `Qwen4-35B-A3B` Stage 5/6 SFT and MARL.
