Review of [message-policies-and-manual-signals.md](file:///C:/Users/astro/Desktop/Eridu/docs/proposals/message-policies-and-manual-signals.md) and [agent-chosen-wakes.md](file:///C:/Users/astro/Desktop/Eridu/docs/proposals/agent-chosen-wakes.md) against [build-plan.md](file:///C:/Users/astro/Desktop/Eridu/docs/build-plan.md) and [economy-spec.md](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md).

---

### 1. Determinism, Boundedness, Auditability, Prompts, Proofs, and Storm Caps — Gaps

* **Missing pre-wake phase ordering (determinism):** In [economy-spec.md](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L108-L135), Phase 2 is the Signal pass and Phase 3 is Explicit actions (wakes). Wake rules and compute-routing policies must execute in a fixed, deterministic order **between Phase 2 and Phase 3**:
  1. Wake rules evaluate using only day `d-1`'s committed inbox + day `d` Phase 2 signals (messages sent in Phase 4 never trigger same-day wakes).
  2. Compute-routing policies allocate day `d`'s fresh credits before adapter calls are dispatched (single-hop only, so same-day cycles `A -> B -> A` cannot occur). Because a seat's **reply** arrives *after* its wake already spent compute, reply-time compute routing must apply starting day `d+1` (or only to unspent/leftover credits).
  3. Manual flags raised/cleared in Phase 3 must only become visible to Phase 2 signals on day `d+1` (preserving B3's frozen post-signal snapshot for Phase 4).
* **Three $O(N)$ / unbounded prompt-size gaps (violating B10 at $N = 50$):**
  1. **Manual flags:** "Visible to the swarm" at 4 flags/seat = **200 flags** at $N = 50$, with no byte cap on flag names. Must cap flag names (e.g., $\le 24$ ASCII bytes) and scope prompt visibility to the existing $\le 12$ roster + $\le 4$ subscriptions (with an omission marker).
  2. **Sleep & wake-rule status:** "The sender always sees that the recipient is asleep, until when, and whether its wake rule covers this sender" is $O(N)$ if shown for all peers. Must live inside the bounded roster/subscriptions, plus a next-wake delivery notice if a seat messages an unlisted sleeping peer.
  3. **Compute & transfer history:** "Every wake shows the seat where its allocation went each day, and what it received from others" grows as $O(\text{sleep\_days} \times N)$ (up to $15 \times 49 = 735$ entries at $N = 50$). Must be summarized in constant space (own allocation summary over the sleep window + grouped incoming transfers: total, donor count, top-$K$ donors, omission marker — matching [economy-spec.md](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L306-L309)).
  4. **Manual & header budgets:** Expanding the manual and adding `(tag, good, number)` headers must stay inside the 32,000-byte / 8,000-token wake ceiling and 50-byte DM header budget tested at $N = 50$.
* **Unbounded pending-inbox queue during sleep:** Counting message expiry in recipient **wakes** ([economy-spec.md](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L302)) means 0 messages expire while a seat sleeps. Over 19 sleeping days at $N = 50$, one sleeping seat can accumulate up to $3 \times 49 \times 19 = 2{,}793$ queued DMs. A hard per-recipient pending queue cap with explicit backpressure (reject or drop-oldest + sender expiry notice, per B9/B10) is required.
* **Ambiguous inbox signal semantics:** "Unread requests to me" does not specify whether signals scan the full deferred queue or dropped broadcasts, nor when messages become "read" (causing repeated daily firings on the same unread message while asleep). Signals need exact, bounded primitives (e.g., counts of newly-arrived or bounded-queue messages, never dropped broadcasts).
* **Missing delivery proofs & C2 stop-rule separation:**
  * Byte-span delivery proofs + absence tests are needed for **six** new channels: message tags, manual flags (and cleared absence), peer sleep/wake-rule indicators, early-wake trigger reasons, compute/transfer ledgers, and policy-sent messages (carrying provenance `policy:<id>@v<ver>`).
  * C2 stop rules and receipts must partition seat-days into `{awake_ok, awake_failed, sleeping}` so planned sleeps never abort days or increment failure streaks, and a 0-wake day commits cleanly with 0 adapter calls.
* **Storm-cap gaps:**
  * B7's batch cycle check only rejects **same-day** signal DAG cycles; it does **not** stop cross-day policy-message loops (`A's policy -> msg to B -> next day B's signal -> B's policy -> msg to A`).
  * Policy-sent `all` broadcasts would flood the 4-broadcast/wake inbox limit.
  * "3 a wake" is undefined for a sleeping seat and allows awake seats to double-dip unless changed to **3 per day** shared across manual (Phase 3) and policy (Phase 4) messages.

---

### 2. Conflicts with B7, B8, E1, and Stage Order

* **B7 (Automation cannot buy extra actions; static fan-in; tier order):**
  * **Economic actions:** Shared 4/day allowance holds cleanly (sleeping seats run only allow-listed policies inside the same 4/day cap; bank bonus is compute-only).
  * **Message cap:** Must change from "3 per wake" to **3 per day** (shared between Phase 3 manual and Phase 4 policy messages, failed attempts counted) so awake automation buys no extra talk.
  * **Static fan-in violation:** Unscoped signals like "unread requests to me" or reading all peers' flags have fan-in $N - 1$ (49 at $N = 50$), violating B7's capped static fan-in. Fix by exposing $O(1)$ engine-computed local inbox counters (`inbox_count(tag, good)`) and capping per-peer signal/flag inputs statically.
  * **Tier 3 scope:** B7.3 allows *one* automatic action (gift or exact-request fill). Policy-sent messages are a second action class and must be a separate sub-switch (`B7.3b`) after `B7.3a`.
* **B8 (Compute budgets):**
  * **Bonus vs. equal issuance & cost calibration:** B8 issues the same credits per seat using discrete per-model calibrated effort tiers. A positive banking bonus mints extra credits proportional to sleep rate, interacting unevenly with different model families' effort-price ratios and breaking equal-budget comparability unless `bank_bonus = 0` is kept as the control switch.
  * **Discrete effort & transport refunds:** Replies cannot spend arbitrary fractional credits on a wake; credits must be **integers** mapped to discrete effort levels (`low`/`med`/`high`), and an awake seat must retain $\ge \text{min\_effort}$ before transferring. Transport failures (B8) must refund spent credits *without* awarding a sleep bonus.
  * **Fixed-effort primary baseline:** B8 and C3.5 require a fixed-effort baseline and a fixed non-transferable budget control; sleep, banking, bonus, and transfers must all be off in those controls.
* **E1 (Relative benchmark & same-$N$ ablations):**
  * Bundling tags, flags, policy-messages, sleep, banking bonus, and transfers prevents attributing gains via same-$N$ ablations. Each needs its own manifest/fingerprint switch.
  * Uncapped compute transfers create an $O(N)$ scaling advantage (1 seat receiving $(N-1)C$ credits/day at $N = 20$ vs $2C$ at $N = 3$), distorting $N$-scaling comparisons unless daily transfer inflow and bank balance are capped independently of $N$.
* **Stage order conflict:** [message-policies-and-manual-signals.md](file:///C:/Users/astro/Desktop/Eridu/docs/proposals/message-policies-and-manual-signals.md#L24) groups wake rules into Stage 3, whereas [agent-chosen-wakes.md](file:///C:/Users/astro/Desktop/Eridu/docs/proposals/agent-chosen-wakes.md#L55) places sleep after Stage 4 compute budgets. Wake rules have no effect until sleep exists and belong in Stage 4b. (Also note a minor internal contradiction in [agent-chosen-wakes.md](file:///C:/Users/astro/Desktop/Eridu/docs/proposals/agent-chosen-wakes.md#L53): "Should a direct message be able to wake it?" is already answered in its own §3 by the seat's wake rule.)

---

### 3. Exploits and Degenerate Strategies (with Arithmetic)

1. **Compute routed to one seat ($O(N)$ "Hive-Mind / Officer" concentration):**
   * Each seat needs only ~5–8 wakes in a 20-day run to build/upgrade a Level 3 chain and houses (4 actions/wake, minimum 3 days for L1→L2→L3), leaving **12–15 sleeping days (60–75% sleep rate)** while listings and tier-3 policies run automatically.
   * If $N - 1$ sleeping seats route daily allocation $C$ to Seat 1, Seat 1 receives $N \cdot C$/day: **$3C$/day at $N = 3$**, **$20C$/day at $N = 20$**, **$50C$/day at $N = 50$**.
   * If `high` effort costs $k \cdot C$ (e.g., $k = 4$), a swarm at $N = 3$ gets **0** permanent `high` seats (max 75% `high` rate on 1 seat), while at $N = 20$ it gets **5** permanent `high` "officer" seats (or 1 permanent `high` coordinator waking all 19 workers synchronously via a single `all` broadcast).
   * **Fix:** Cap **daily transfer inflow per seat** (e.g., $\le 2C$ or $3C$, independent of $N$) and **max bank balance** (e.g., $2 \times \text{max\_effort}$).
2. **Bank bonuses (API cost inflation, bonus laundering, and compounding):**
   * **Spend explosion:** At $N = 20$, $T = 20$ days, baseline budget is $400C$. If 15 seats sleep 16 days each ($240$ skipped seat-days) with a 25% bonus ($b = 0.25$), they bank $240 \times 1.25C = 300C$ — minting **$60C$ extra credits** ($460C$ total). If spent on higher-effort wakes or transferred ("bonus laundering"), the sleeping swarm spends **15% more real API USD than a swarm that never slept**, reversing the cost goal of [agent-chosen-wakes.md](file:///C:/Users/astro/Desktop/Eridu/docs/proposals/agent-chosen-wakes.md#L10). Even for a single seat sleeping 3 days and waking Day 4, banked + Day 4 = $3(1.25C) + C = 4.75C > 4C$ baseline.
   * **Compounding blow-up:** If bonus applied to the *existing* bank balance rather than only that day's skipped $C$, at $b = 0.20$ over 15 sleeping days a seat accumulates $C \frac{1.2^{16}-1.2}{0.2} = \mathbf{86.4C}$ vs $18C$ simple ($4.8\times$).
   * **Transfer-while-sleeping loophole:** If a sleeping seat routes $C$ to a peer and still collects the banking bonus on it, sleeping becomes a free $+b$ transfer multiplier.
   * **Fix:** Bonus applies **once** (non-compounding), strictly to that day's **saved own base allocation** (never to transferred credits, prior balance, or failed-wake refunds); **bonus credits are non-transferable**; pair with a per-seat bank cap and run `bank_bonus = 0` as the cost-neutral control.
3. **Tags, numbers, and flags as covert / cap-bypassing channels:**
   * **Tags on manual messages:** 4 tags $\times$ 9 goods = 36 states ($\approx 5.17$ bits) — negligible next to 400 bytes, *provided* templated `number` is bounded to `0..1,000,000` (7 ASCII bytes; an unbounded Python int would smuggle arbitrary kilobytes past the 400-byte limit).
   * **Inbox-cap bypass via tag counters:** With 4 tags $\times$ 9 goods = **36 independent counters**, if signals count all queued/deferred DMs or dropped broadcasts beyond the 8-DM / 4-broadcast inbox ceiling, up to 36 peers at $N = 50$ can transmit an unlogged 36-channel count vector to Seat B without those messages ever appearing in Seat B's prompt.
   * **Manual flags as free global broadcasts:** Broadcasts are capped at 1/day (400B) and only 4/wake are shown ($\approx 21\%$ reach at $N = 20$); posts reach $\le 4$ subscribers in full. Unrestricted free-text flags visible to all $N - 1$ seats grant every seat 4 guaranteed global broadcasts/day (at 32B each, $128\text{B/seat} = 2{,}560\text{B/day}$ at $N = 20$), completely bypassing B9/B10's communication caps.
   * **Float compute-transfer steganography:** Fractional transfers would leak arbitrary bits and risk float nondeterminism; integer credits prevent both.
   * **Fix:** Integer `0..1,000,000` cap on message `number`; integer credits; scope flag visibility to roster/subscriptions + static fan-in cap; restrict message signals to bounded delivered/newly-arrived sets (never dropped broadcasts).
4. **Flags & policy messages triggering peers' policies (stuck-flag drain, wake storms, ping-pong):**
   * **Stuck-flag allowance/stock drain:** Flags persist until cleared. A sleeping or forgetful seat leaving `"need-bread"` raised triggers peers' `give` policies every day, draining stock (risking house starvation from 9→0 workers) and burning up to 4/4 automated actions/day.
   * **Level-triggered wake storms:** If 15 seats have a level-triggered wake rule on `flag(Leader, "alert")`, one un-cleared flag wakes all 15 seats **every single day** ($15C$/day wasted; up to $49C$/day at $N = 50$), even if they immediately re-enter `sleep`.
   * **Cross-day policy-message ping-pong:** `A: request -> B: offer -> A: request` crosses day boundaries, bypassing B7's same-batch cycle check; 10 pairs over 20 days generate 400 useless DMs, clogging the 8-DM inbox.
   * **Fix:** Make wake rules on flags/signals **edge-triggered** (transition since sleep began); ban policy-sent `all` broadcasts; cap policy-sent messages at $\le 2$/day (within the 3/day cap) with per-`(recipient, tag, good)` daily dedup; expose `source=policy` to wake rules so seats can ignore automated wake triggers; show active raised flags prominently in the raiser's own wake.

---

### 4. Placement in Stage Order (C3)

* **Stage 1 (Core settlement):** No proposal features. Add only the hard **pending-inbox queue cap** alongside the existing wake-counted message expiry ([economy-spec.md](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L302)).
* **Stage 2 (Full economy, waves, bot curves, flatness calibration):** Unchanged, keeping E1 solo-bot flatness clean.
* **Stage 3 (Policies & signals, preserving B7 order with independent switches):**
  * `3.1a` (B7.1): Message tags (`request`/`offer`/`status`/`alert` + good + bounded int) and bounded message-count signal primitives.
  * `3.1b` (B7.1): Manual flags (separate switch).
  * `3.2` (B7.2): Immutable versioned adoption (unchanged).
  * `3.3a` (B7.3a): First allow-listed automatic action — gift or exact-request fill (unchanged).
  * `3.3b` (B7.3b): Policy-sent templated direct messages (separate switch, after `3.3a`).
  * `3.4` (B7.4): Stateful chains (last, unchanged).
* **Stage 4 (Compute budgets — B8, split into 4a and 4b):**
  * `4a`: Fixed-effort baseline, discrete integer effort calibration, fixed non-transferable budget control, and reply-time compute transfers (with inflow & bank caps).
  * `4b`: Agent-chosen `sleep`, edge-triggered **wake rules** (reusing Stage 3 signal predicates), **compute banking** (tested at `bank_bonus = 0` first, then `> 0`), and **compute-routing policies** — each behind its own switch.
* **Stage 5 (Scale & pilots):** Keep fixed-effort as the primary preregistered benchmark (C3.5) and run Stage 3/4b mechanisms as preregistered same-$N$ ablations.

---

FINAL: AGREE WITH CHANGES
- Insert deterministic pre-wake phases between Phase 2 (Signal pass) and Phase 3 (Wakes) for (a) wake-rule evaluation on committed `d-1` inbox + day `d` signals and (b) single-hop compute-routing policies on day `d`'s fresh allocation, with reply-time compute routing applying from day `d+1` and Phase 3 manual flags visible from day `d+1` Phase 2.
- Bound all new prompt sections to $O(1)$ at $N = 50$: cap manual flags ($\le 4$/seat, $\le 24$ ASCII bytes), show peer flags and sleep/wake-rule status only within the $\le 12$ roster and $\le 4$ subscriptions (plus sender delivery notices), group the wake's compute/transfer log with an omission marker, and verify the expanded manual under the 32,000-byte / 8,000-token ceiling.
- Add a hard per-recipient pending-inbox queue cap (reject or drop-oldest with sender notice), restrict message-reading signals to bounded engine counters over delivered/newly-arrived messages (never dropped broadcasts or unbounded unseen queues) plus statically declared peer lists under B7's fan-in cap, and bound templated message `number` to integers `0..1,000,000` inside the 50-byte header budget.
- Add byte-span delivery proofs and absence tests for tags, manual flags, sleep/wake-rule status, early-wake trigger reasons, compute/transfer ledgers, and policy-sent messages (with `policy:<id>@v<ver>` provenance), and classify seat-days into `{awake_ok, awake_failed, sleeping}` so planned sleep never triggers C2 aborts or failure streaks and 0-wake days commit cleanly.
- Change the message cap from 3 per wake to 3 per day shared across manual Phase 3 and policy Phase 4 (counting failed attempts), restrict policy-sent messages to direct-only (no `all` broadcasts) capped at $\le 2$/day with per-`(recipient, tag, good)` daily dedup, expose `source=policy` to wake rules, and make wake rules on flags/signals edge-triggered since sleep start.
- Denominate compute credits in whole integers mapped to B8's discrete calibrated effort tiers, require awake seats to retain $\ge \text{min\_effort}$ before transferring, refund transport failures without granting a sleep bonus, apply any banking bonus once (non-compounding) only to that day's saved own base allocation as non-transferable credits, and cap per-seat daily transfer inflow (independent of $N$) and max bank balance.
- Place the pending-inbox cap in Stage 1, message tags/signals (`3.1a`), manual flags (`3.1b`), and policy-sent messages (`3.3b`, after `3.3a`) as separate Stage 3 switches, core B8 compute budgets in Stage 4a, and sleep, wake rules, banking (`bank_bonus = 0` control vs `> 0`), and compute-routing policies as separate switches in Stage 4b.
