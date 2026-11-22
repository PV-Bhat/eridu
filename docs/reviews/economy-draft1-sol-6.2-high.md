## 1. Build-plan fit

The draft fits the stage 1 scope, with these gaps.

- **B1, B2, E2:** Shared scoring, frozen prices, unrestricted construction and no space fit. B1 needs explicit valuation of starting buildings and goods held in commission escrow, including at the final close.
- **B3, B4, B6:** The day phases, settlement loop, exchange and fixed commission class fit. Missing rules cover failed wakes and submissions, deadline boundaries, and payout ties across days. The recovery and housing-spam tests assert properties the mechanics fail. The six-order view also hides one of seven orders at N=20, with no discovery rule.
- **B5/E3, B7, E1, B11:** Trader waves, policies and calibration are correctly deferred. Carry forward E3’s matched baseline and notice tests, B7’s frozen post-signal snapshot and shared allowance, and E1/B11’s bot curves, preregistered flatness tolerance, held-out validation, rule fingerprint and same-N ablations.
- **B8–B10, C2–C4:** Cross-reference the stage 1 runner and test requirements. The draft omits per-attempt receipts and telemetry, exactly-once acceptance and delivery testing, retry and stop rules, the analyzer and mock load test, recipient-prompt byte proofs and absence tests, post-version exposure records, and mutation coverage. The manual test needs to check behavior as well as table values.

## 2. What the economy rewards

- **Coordination pays and is optional.** With six workers, one level-3 extractor nets `24 − 3 = 21` value per day. Three level-1 extractors net `12 − 3 = 9`. For the first commission, three seats can use starting bread and make four cloth and four furniture per respective specialist per day on days 2–3, then deliver the basket on day 4. A solo seat can build flax, weavery and two houses on day 1, then build woodlot and joinery and escrow 10 bread on day 2. That uses 16 timber and 10 bricks. It makes eight cloth across days 2–3 and four furniture on day 4, then finishes on day 5 if the deadline includes that day. The premium is `90 − 60 = 30`.
- **Unfed housing is a profitable labor strategy.** Two unfed houses cost goods worth `4 + 4×3 = 16`, all retained as book value. Their two workers can staff an additional level-1 extractor for `4 − 1 = 3` net value per day after upkeep. The test claiming spam gains nothing is false. Stockpiling earns full reference value, but a successful commission beats holding the same basket by 30. Last-day construction is score-neutral as a transaction. Listing abuse remains possible under a literal implementation that reapplies the advertised quantity to each taker.
- **A reachable swarm deadlock exists.** Have every seat build two processors whose inputs it lacks on day 1 and put them first. They take all four workers while the houses are fed. Starting day 2 with 12 bread, the houses exhaust it by day 7. Tax continues through day 8, leaving `30 + 7×(2 − 4) = 14` coin. Days 9–12 drain `4 + 4 + 4 + 2`. At zero coin and bread, the remaining workers cannot run the farm, and no seat can fund recovery.

## 3. Determinism gaps

- **Phases and staffing** — Specify whether the opening snapshot includes tax and workers, when settings apply, how upkeep treats empty buildings, and which house or processor gets scarce inputs first. Define when new houses supply their first worker, when upgrades affect staffing and consumption, how demolition affects the current day, and what happens when multiple actions target a pending building.
- **Refusals and fills** — Define invalid replies, excess actions, valid empty replies, name resolution, quantity bounds and whether refused actions leave state unchanged. Specify live listing stock, remaining quantity and `keep` precedence, including depletion, replenishment and coin eligibility. Define commission escrow, deadline inclusivity, same-close ordering, final-day returns and payout rounding across multiple days.
- **Accounting and wake bounds** — A level-1 farm returns one timber on demolition and loses `6 − 1 = 5` score. Specify whether refunds round per payment or across cumulative costs, and reconcile book value, escrow and settled goods in the ledger. Publish numeric byte and token ceilings, reserved inbox space, deterministic overflow and tie-breaks, and compaction for growing own-state and history. At N=50, one seat can receive 147 peer broadcasts in a day against 12 inbox slots.

FINAL: AGREE WITH CHANGES
- Add a deterministic recovery path from zero coin and test the reachable swarm-wide stall.
- Replace the housing-spam assertion with a test of profitable unfed labor and constrain it if it crowds out supplied housing.
- Specify phase timing, lifecycle rules, reply validation, atomic partial fills, deadlines, payout rounding and ledger treatment.
- Make wake limits and discovery executable, including inbox overflow and access to omitted orders.
- Cross-reference the agreed stage 1 runner and verification gates, and preserve the deferred benchmark requirements.