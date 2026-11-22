Review of draft 2 of [economy-spec.md](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md) against my draft 1 review ([economy-draft1-gemini-4-neon-high.md](file:///C:/Users/astro/Desktop/Eridu/docs/reviews/economy-draft1-gemini-4-neon-high.md)) and [build-plan.md](file:///C:/Users/astro/Desktop/Eridu/docs/build-plan.md).

---

### 1. Status of Draft 1 Requests

- **Adopted cleanly:**
  - **#3 (Day-20 starvation/vaulting):** Phase 6 skipped on the last day ([economy-spec.md#L123](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L123), [#L315](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L315)).
  - **#4 (Escrow in wealth & conservation):** Included in Section 7, Section 8 wealth formula, and Section 11 #1 ([economy-spec.md#L211-L212](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L211-L212), [#L231](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L231), [#L309](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L309)).
  - **#5 (Explicit phases for settings, build costs, house demolish):** Specified in Sections 3–4 ([economy-spec.md#L85](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L85), [#L99-L100](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L99-L100), [#L111-L116](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L111-L116)).
  - **#6 (Phase 6 house order, Phase 5 processor order, pending-building refusals):** Adopted ([economy-spec.md#L119-L123](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L119-L123), [#L159](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L159)), except for one `<type> L<level>` target ambiguity (see §2).
  - **#8 (`demolish` cumulative rounding & Section 11 #2 fix, deadline `d+1..d+6`, settlement-over-expiry, payout remainder):** Adopted cleanly ([economy-spec.md#L97-L98](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L97-L98), [#L126](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L126), [#L201-L203](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L201-L203), [#L215-L216](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L215-L216), [#L312](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L312)).
  - **#10 (Name normalization, C4 byte-span delivery/absence proofs, executable manual tests, mutants):** Adopted ([economy-spec.md#L164](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L164), [#L291-L300](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L291-L300), [#L319-L325](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L319-L325)).

- **Adopted with defects or distortions:**
  - **#1 (0-coin/0-bread deadlock & Section 11 #3):** The deadlock is resolved by the subsistence crew + upkeep debt, **but** the upkeep-debt rule introduces a Phase-3 repayment bypass (see §2).
  - **#2 (Unsupplied housing spam & Section 11 #4):** Housing spam is eliminated (`0` workers for active level 0), **but** Section 11 #4 ([economy-spec.md#L314](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L314)) is **false** under `workers = max(2, sum)`: the *first* supplied L1 house adds **0** workers above the 2-worker subsistence floor, not 2.
  - **#7 (`list`/`take`/`give`/`deliver` & validation):** Mostly adopted, **but** Section 5 has two internal contradictions: `take` omits `max(0, ...)` ([economy-spec.md#L155](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L155)), and the `1..1,000,000` quantity rule ([economy-spec.md#L163](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L163)) conflicts with `list <good> 0` and default `keep = 0` ([#L172-L174](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L172-L174)).
  - **#9 (Wake bounds & B9/B10 compliance):** Mostly adopted (ceilings, grouped buildings, 30-line log, top-3 listings for all goods + coin, shortages, roster discovery, post-version tracking, DM/broadcast split, manual contents), **but** `priority` (and potentially `escrow`) in Section 9 #3 remains unbounded under B2, text caps are in *characters* while ceilings are in *bytes* (breaking the 4,000-byte inbox reserve and 32,000-byte ceiling in worst cases), and several wake tie-breakers are unspecified (see §2).

---

### 2. Audit of Draft 2 New Rules (Arithmetic)

1. **Upkeep debt — Phase-3 repayment bypass (exploit & contradiction):**
   - [economy-spec.md#L81](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L81) states *"Debt is repaid from coin first at the next open, before the seat can spend coin on anything,"* and [#L83](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L83) says *"Costs (section 3) and gives cannot use debt. They need coin in stock."*
   - Because debt repayment runs **only** in Phase 1 Open ([#L105](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L105)), a seat `A` with `debt = 30, coin = 0` can bypass repayment 100% deterministically on any day if a zero-debt teammate `B` (who holds pooled coin and collects commission payouts) posts `list coin 100 0`:
     - Day `d` Phase 1 (Open): `A` has `0 coin` → `0` debt repaid (`debt = 30`).
     - Day `d` Phase 3 (`A`'s turn): Action 1 `take B coin 10` (`A` now has `coin = 10, debt = 30`); Action 2 `upgrade <building>` (`-10 coin` from stock → **succeeds**). `A` ends Phase 3 with `coin = 0, debt = 30`.
     - Day `d+1` Phase 1 (Open): `A` again has `0 coin` → `0` debt repaid.
   - The same bypass occurs via `give B A coin 10` whenever `B` precedes `A` in seeded order.
   - **Note on zero-interest debt:** Even after closing the Phase-3 bypass by immediately netting any received coin against debt (`paid = min(coin, debt)` on tax, payout, `give`, and `take`), `1` debt has the exact same wealth impact (`-1`) as `1` coin paid, with zero interest or cap. A seat that upgrades first and then runs `upkeep > tax` (e.g., 2 subsistence workers in an L3 processor: `0 tax, 3 upkeep` → `+3 debt/day`, saving `54` liquid coin over 18 days) never drains settlement liquid coin, softening Section 8's coin tightness; immediate auto-netting on all coin receipts at least guarantees an indebted seat can never spend coin until its debt is cleared.

2. **Recovery path (Section 11, test 3) — Verified, no stall:**
   - Start: 2 L1 houses (active level 0), L1 farm, L1 bakery, `0 coin, 0 bread, 0 grain, 0 debt`.
   - **Day 1:** Open `0 tax`, `max(2, 0) = 2` workers. Priority `[farm, bakery]` → farm (`2w`) makes `4 grain`, `1` upkeep → `debt = 1`. Bakery unstaffed (`0` upkeep). Phase 6: `0 bread` → houses stay active L0.
   - **Day 2:** Open `0 tax, debt = 1, 2` workers. Seat flips free `priority` to `[bakery, farm]`. Bakery (`2w`) turns `4 grain → 4 bread`, `1` upkeep → `debt = 2`. Phase 6: both L1 houses consume `1 bread` each → both reach **active level 1** (`2 bread` left).
   - **Day 3:** Open `+2 tax` repays `debt = 2` → `coin = 0, debt = 0`, `4` workers. Farm (`4 grain`) and bakery (`4 bread`) both run → `2` upkeep → `debt = 2` (repaid at Day 4 Open). Net `+2 bread/day` (`+6 wealth/day`) sustainably.
   - Recovery succeeds by Close of Day 2 (active L1) and Day 3 Open (`4` workers, `0` debt), provided the seat swaps `priority` on Day 2 (otherwise 2 workers stay on the farm forever). Note that because L1 `tax (2) == upkeep (2)`, the recovered seat carries a rolling `2` debt overnight cleared each Open, so immediate auto-netting on coin receipt preserves recovery cleanly.

3. **Subsistence crew (`max(2, sum)`) — Section 11 #4 contradiction:**
   - `0` supplied L1 houses → `max(2, 0) = 2` workers (`0` net housing cost).
   - `1` supplied L1 house → `max(2, 2) = 2` workers (`-1 bread + 1 tax = -2 wealth/day` for **0** extra workers).
   - `2` supplied L1 houses → `max(2, 4) = 4` workers (`-4 wealth/day` for `+2` extra workers).
   - Therefore [economy-spec.md#L314](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L314) (*"A supplied level 1 house adds 2"*) fails for the first supplied L1 house; it only holds starting from the second L1 house (or a supplied L2 house adds `5 - 2 = 3`).

4. **Listings, validation & targeting ambiguities (Section 5):**
   - **`take` fill bug:** [economy-spec.md#L155](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L155) gives `min(qty, listing remaining, stock − keep)` without `max(0, ...)`. When `stock < keep` (e.g., `stock = 2, keep = 5`), that yields `-3` instead of `0` (refusal), contradicting [economy-spec.md#L187](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L187).
   - **`list` quantity `0` conflict:** [economy-spec.md#L163](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L163) requires quantities in `1..1,000,000`, contradicting `list <good> 0` and default `keep = 0` ([#L172-L174](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L172-L174)).
   - **Pending `<type> L<level>` targeting:** If a seat has two L1 houses (`h1, h2`) and submits `[["upgrade", "house L1"], ["upgrade", "house L1"]]`, [economy-spec.md#L158-L159](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L158-L159) does not say whether the second action resolves to `h1` (lowest ID of that type/level → refused because pending) or skips pending buildings to resolve to `h2` (succeeds).

5. **Wake size & determinism gaps (Section 9):**
   - **Unbounded `priority` (and `escrow`):** Section 9 #3 ([economy-spec.md#L262-L263](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L262-L263)) groups buildings when `> 12`, but prints `priority` uncapped. Under B2 (no plot limits), `500` buildings produce an `O(buildings)` `priority` list that can breach the `32,000`-byte ceiling in Section 11 #10. `escrow` should also be explicitly grouped by good (not `O(N)` per open order).
   - **Characters vs bytes & inbox reserve math:** Section 5 caps text in *characters* (`300` msg, `600` post, `1,000` note), while Section 9 caps wakes in *bytes* (`32,000` total, `4,000` inbox reserve). Even in ASCII, `8 × 300 + 4 × 300 = 3,600` body bytes + 12 sender/day headers (~`480–720` bytes) + deferral/expiry/reach notices exceeds `4,000` bytes. With 4-byte UTF-8, `12 × 1,200 + 5 × 2,400 + 12 × 240 + 4,000 = 33,280` bytes exceeds the entire `32,000`-byte wake ceiling before the manual, state, digest, commissions, and log.
   - **Unspecified tie-breakers:** `"seat order"` on listings ([economy-spec.md#L269](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L269) — fixed vs seeded order?), same-day direct message ordering ([#L283](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L283)), which day's seeded order selects broadcasts ([#L284](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L284)), and roster tier-1 scope (DMs only vs broadcasts), intra-tier ties, and `"two largest buildings by output"` (full capacity vs yesterday's output, plus tie-break) ([#L271-L276](file:///C:/Users/astro/Desktop/Eridu/docs/economy-spec.md#L271-L276)).

6. **Last-day consumption, escrow, and commission payout rounding — Clean:**
   - Skipping Phase 6 on Day 20 closes the vaulting exploit (`19 × 2 + 4 = 42` idle bread = `126` wealth over 20 days).
   - Escrow balances conservation across delivery, settlement (`+30`), and Day-20 close (settlement runs before expiry).
   - Payout rounding: each unit is worth `3` (`90 × 3u / 60 = 4.5u`), so `2k` odd-unit contributors leave remainder `k ≤ m/2 ≤ m`, never exceeding contributor count, and `(first_delivery_day, that_day_seeded_order)` is a strict total order.

---

FINAL: AGREE WITH CHANGES
- Repay upkeep debt immediately on any coin receipt (tax, commission payout, `give`, `take`) so a seat can never hold both `coin > 0` and `debt > 0` or bypass repayment via same-turn `take coin` + `upgrade`.
- Fix Section 11 #4 to match the `max(2, sum)` subsistence floor (the first supplied L1 house adds 0 workers above the 2-worker floor; a second supplied L1 house adds 2, and a supplied L2 house adds 3).
- Fix Section 5's `take` fill formula to `min(qty, listing remaining, max(0, stock − keep))`, allow `0..1,000,000` for `list` `<qty>` and `<keep>`, and specify whether `<type> L<level>` skips buildings with a pending action.
- Bound `priority` (and specify `escrow` grouped by good) in Section 9 #3 so wakes stay `O(1)` under unbounded builds, enforce text caps in UTF-8 bytes, and ensure max inbox content (8 DMs + 4 broadcasts + headers/notices) fits within the reserved inbox byte budget.
- Define the remaining Section 9 tie-breakers: `"seat order"` on listings (fixed vs seeded), same-day direct message order, which day's seeded order picks broadcasts, and roster tier-1 scope (direct messages only), intra-tier ties, and `"two largest buildings by output"`.
