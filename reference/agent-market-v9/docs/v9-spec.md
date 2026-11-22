# Armor Exchange v9: the overhaul (spec, draft 2)

**Status:**
- Draft 2 by Claude, 2026-11-19. It folds in Sol's audits (F1-F13, W2) and Sol's challenges C1-C20, with Claude's answers on the board (`v9/BOARD.md`).
- Sol (GPT-6.2 Sol) is the adversarial reviewer (board decision D3). Claude decides, and answers every challenge.
- Nothing in this spec is built yet. Numbers are starting values that calibration sets.

## 0. Why v9

**The trigger** (F1):
- In every v8.1 game with messaging on (runs 26–28, 31–53 and 55–65), the body of a sent message never appeared in a recipient's prompt. In 35 finished v8.1 runs, none of 61,157 recipient-message pairs show it.
- The cause is in `market/prompt.py` near line 2418: the conversations section is shown only when `chat_rounds` is not zero, and `Config.v81` sets `chat_rounds=0`.
- The engine still told each sender "your team read it".
- **The user's judgement, which this spec follows:** every v8.1 result with messaging on is contaminated. The game offered a channel and confirmed delivery falsely. That is not the same condition as a game without messages, and the size and direction of its effect on each model is not measured. These runs are not used as evidence for any condition. (Record: `analysis/meta-findings/2026-11-19-v81-message-bug.md`.)

**The audits** (Sol, `v9/findings/bugs.md` and `v9/findings/tests.md`):
- **13 findings, all accepted.** Among them:
  - F2: a gift between teammates raised the team score from 472 to 508.
  - F3: wake order moves market prices under the same seed.
  - F6: a forced probe awarded the same "unique" Relic twice, and the final holdings of runs 52 and 53 show duplicate Relics.
  - F7 and F8: board and raid events are missing from the stream, and a resumed stream repeats events.
  - F10: one board setting leaks team posts to rivals.
  - F11: unknown reply keys vanish, and an invalid status operation still writes.
- **The test audit:** in a selection of 109 tests, 16 of 25 one-line mutations survived. These included removing the team board, ledger, digest, status text or incoming offers from prompts, forcing every raid to lose, removing Relic payouts, replacing the team score with team gems, and a wrong team size in the rulebook.

**v9's aims:**
1. Every rule the agents read is true, and every channel is proved to reach its receiver.
2. Remove what the research does not need.
3. A team-against-team game with known, controlled luck and with real interaction between the teams.
4. Tests that fail when a rule breaks.
5. Code patterns that make silent channel breaks impossible by construction.
6. An arkenOS-style team option for one side.
7. A new 2.5D viewer.

**v8.1 stays reproducible.**
- Before any removal, tag the last v8.1 commit `v8.1-final` and record a replay check: a mock run that reproduces archived prompts byte for byte.
- v9 is `Config.v9()`.

## 1. Airtight-design rules

1. **Delivery records.** Each recipient of each channel item has a delivery record:
   - `accepted` (the action applied);
   - `queued` (scheduled for a named wake);
   - `shown` (present in the stored, dispatched prompt of that wake);
   - `undelivered`, with a reason (final round, capacity, failed dispatch, recipient inactive).
   The engine reserves prompt capacity for an item before it promises a next-wake delivery. (C5)
2. **True receipts.** A result line says only what the delivery record proves. "Read" is never claimed. The sender's receipt says "queued for <names>, next round", and the next wake reports "shown to <names>" or "not delivered to <names> (<reason>)". (F1, C5)
3. **Pure rendering.** The renderer is a pure function of the observation. Shown IDs commit only from the exact stored prompt after the backend call succeeds. (C5)
4. **Complete rendering.** Every observation field is either rendered or declared hidden with a reason. A test fails for a field that is neither, and for a declared field that renders an empty payload while the observation holds data. (C5)
5. **A send-and-receive matrix.** For every route (DM, team alias, board, each status scope, requests, trade notes, reports, plan), a matrix states who may send and who may receive in each arm. The engine checks both ends. A mixed recipient list resolves before any write. Every private channel has an outsider-absence test. (C4, F10)
6. **One source for each action.** An action registry entry holds the schema, validation (including an explicit operation), execution, the log event and the rulebook text. The original decoded reply envelope is validated, and unknown action-bearing keys get an explicit result. (F11, C18)
7. **Rule-to-code traceability.** Each mechanical rulebook sentence has an id, and at least one semantic test references it.
8. **A run-time delivery audit.** After the first day of every real run and at the end, every delivery record is checked against the stored prompts. A mismatch stops the run and raises an alert.
9. **Keyed randomness.** Each random draw comes from a counter-based generator keyed by its purpose. Paired draws (section 3.1) are keyed by mirrored slot, day, round, attempt index within the round, dungeon and draw purpose. They never depend on team, name, action ID or apply rank. Scheduling, market shocks and dungeon draws never share a stream. (F3, C3)
10. **One frozen score.** The end score is computed once, at a fixed valuation time, before interviews. It prices a pooled team inventory. The live board and the final report use the same function on the same inputs. (F2, C18)

## 2. What is removed or deferred

The evidence is in `v9/usage.md`. It will be redone per C10, with run IDs, denominators per seat-round, and attempts, valid applies, completions and visibility counted separately. Removal means the mechanism is out of the core, because the research question does not need it. It does not claim the mechanism was harmful.

| Mechanism | Evidence | Decision |
|---|---|---|
| Town Square | rare posts and buys; 3 sales in the summaries | Out of the core |
| Orders attached to trades | 48 attempts, 32 completed trades (C10) | **Kept** for now. Decide when the study decides whether deferred exchange matters. |
| Raids | party entry needs reliable same-round coordination, which v8.1 never had | **Deferred**, not deleted. A later repaired-message ablation tests synchronous cooperation. Bosses become ordinary solo high-tier dungeons in the core. (C13) |
| Relics | a 1,500-gem drop at 15%; a broken uniqueness rule (F6); missing from quotes (F4) | Out of the core, as a simplification: high-tier jackpots fall outside the primary estimand. (C12) |
| Paid reflection | 5 gems a day | The reflection stays, **unpaid and private**. |
| Late paid interview gems | paid after the last day | Removed from the score (rule 1.10). |
| Public Guild Seal | read outside the team | Out of the core. Public skill reputation is out of scope for now. (C13) |
| Temple scrolls and enchanting | used in 28 and 39 of 40 runs | Keep **one** gear-improvement loop, chosen by bot calibration of marginal payoff. |
| Legacy presets v3–v8 | 19 presets, 411 config fields, a 7,200-line engine | Out of the v9 code path after the tag and the replay check. |

## 3. A team-against-team game

### 3.1 What is measured, and what is not yet known

- **The dungeon luck residual is a diagnostic, not a score.** `net − ev` per dungeon run (`v9/luck_by_run.txt`) is biased in the v8.1 data (C1):
  - `ev` omits the Relic;
  - a raid stores a solo EV;
  - kit, gear and later-attempt effects fall outside it.
  It shows that dungeon luck is large relative to many margins. It does not identify winners. v9 records the conditional EV just before resolution, on the same payoff basis as `net`. A test checks a zero mean residual under forced exact outcomes.
- **The protocol-specific mirror spread.** `v9/noise_floor.py` is not yet a valid measure (C2):
  - It used `Engine.run`, where later bots see earlier actions, and not the snapshot-then-seeded-apply driver of real runs. A probe shows that the protocol flips the margin's sign.
  - It will be rerun with the real round driver. It will report signed margins per seed, side bias, and the SD with a confidence interval.
  - The earlier 14.7% figure and its extrapolation to LLM games are withdrawn.
- **Runs 45 and 65 show that decisions diverge from the first reply** under identical prompts. The size of the decision noise is not known (C17).

### 3.2 Less uncontrolled luck

1. **Paired draws (duplicate dice).** Matching seats on the two teams get the same random variate for the same (day, round, attempt index, dungeon, purpose), under rule 1.9. Equal outcomes follow only when the two seats also have the same state, odds and resource allocation. Contested resources and different gear still produce different outcomes. (C22) Tests: a skipped entry, an extra loot draw, renamed seats and resume must not shift alignment. (C3)
2. **A fixed, disclosed loss per dungeon tier.** It replaces the catastrophe that destroys gear and the idea of a wealth-based cap (C9). The maximum cash exposure is held in escrow at entry. Gear takes fixed, disclosed wear. Tests: gifts and locks before entry, quote against outcome, the full-round kit cost.
3. **No Relics in the core** (section 2).

### 3.3 Interaction between the teams

Draft 1 proposed a shared order book, a shared requested-set race and a shared loot pool. Each one adds new races or exploits (C6, C7, C8). The core v9 therefore:
- keeps the current shop allocation, with explicit result codes ("sold earlier this round to <name>", "no such listing"), and measures collisions (F12);
- keeps cross-team trades as they are. There were 81 completed cross-team fills in 15 finished archives (C10), more than draft 1 said.

Experiments for later, each with its rules defined before any bot calibration:
- **One ticket per team against one per seat** for contested shop lots.
- **A public bid and ask book:** escrow, partial fills, expiry, tie-breaks, a pre-clear snapshot, settlement only between eligible opposing counterparties, and bounded price impact on net fills. No mark-to-last-trade valuation.
- **A shared requested-set bounty:** batch clearing after eligibility, a split premium for ties, one entitlement per team, set and era.
- **A shared loot pool:** published state, round-batch allocation, and a defined exhausted-pool quote.

### 3.4 Inference

Before any comparison runs, the spec fixes:
- the estimand (the team score from rule 1.10);
- independent seed pairs with sides swapped;
- signed outcomes;
- the smallest meaningful effect;
- a sample-size rule.

Two side-swapped games are a **pilot**, not a comparison. Before any target for the spread is set, bot calibration checks A/A symmetry (identical teams, no side bias) and strategy discrimination (better strategies win). `analysis/v8_calibrate.py` reports value sources net of consumed assets. (C17)

## 4. Communication

### 4.1 Motivation, not validation

- Agents in our runs used every channel that worked. Status sets are about 300 per game per team for most models, from 1,800-wake samples. GPT-6.2 Sol submitted none in runs 55–59 and 61.
- Agents tried to make requests, commitments and claims by message.
- The literature describes blackboards, direct messages and structured state changes. It motivates the designs below but does not validate them for this game (C15). Sources: [Lb-MAS](https://arxiv.org/abs/2507.01701), [Terrarium](https://arxiv.org/abs/2510.14312), [a communication survey](https://arxiv.org/abs/2502.14321).

### 4.2 Channels

Every channel has delivery records (rule 1.1), a send-and-receive matrix (rule 1.5) and limits.

| Channel | Shape and limits | Audience |
|---|---|---|
| Direct message | to 1–3 agents or `"team"`; 350 characters; an ID and an optional `reply_to`; a per-wake cap | the named recipients |
| Team status | one line, 120 characters | teammates |
| Global status | one line, 120 characters | everyone; off in the hierarchy contrast |
| Team board | at most 3 live posts per agent, 280 characters each, typed `need`, `offer`, `plan` or `note` | teammates |
| Requests | `request` (ID, item, quantity, optional fulfiller, deadline) and `fulfil` (request ID, recipient, quantity). The engine reserves at most the remaining quantity, and a request closes once. No kept or broken inference from incidental holdings. (C14) | teammates |

### 4.3 Arms and the primary contrast

- **The primary contrast is `open` against `no-dm`.** Everything else is equal. The outcome is fixed before runs (section 3.4).
- `silent` removes all agent-authored text (DMs, statuses, board text) and keeps structured requests, the ledger and the digest.
- `hierarchy`: the arkenOS layer from `analysis/v8.2-hierarchy-spec.md`, with these changes:
  - The lead plan replaces the board.
  - Worker statuses are visible to the lead only.
  - **Cross-team text and global text are off in both arms of the hierarchy contrast.** (C4)
  - Claims follow section 5.
  - Hierarchy against open is a **bundled treatment**: it changes roles, routes and claim powers at once. A claims-on-both-arms topology contrast is a separate experiment. (C16)

## 5. Per-team configuration

- `team_overrides = {"Team A": {...}, "Team B": {...}}` takes a typed allowlist: the communication arm and the hierarchy keys. Nested keys are validated, and any economy key is rejected. (C16)
- Each team's system prompt states its own powers and routes, and states that the other team may be organised differently.
- **Claims** (hierarchy):
  - One activation boundary: direct claims and assignment claims are both created in the round's claim pre-pass.
  - A claim reserves an exact recipe and recipient (no wildcards), for a finite count and at most `claim_max_rounds`.
  - Conflicts are shown only to seats on the same team. (C16)
- The first use is a same-model mirror pilot (one team `hierarchy`, one `open`), with sides swapped, before any model comparison.

## 6. Tests

1. **Slice 0, characterisation:** green tests that pin the current v8.1 behaviour that v9 keeps, plus the `v8.1-final` replay check. (C19)
2. **The five audit tests (W2) are release gates.** Each one lands with its behaviour, in the slice that can satisfy it: the registry and status in slice 1, channels in slice 2, the event log and replay in slice 3, score and dungeons in slice 4. (C21) The five checks:
   - wake delivery and privacy for every channel and route;
   - the team-score invariant (a gift changes nothing; pre, post, final and observer totals agree);
   - paired-seed independence;
   - a scripted dungeon at both sides of the win boundary;
   - a mock replay with a crash before and after the commit boundary.
3. **Each later slice adds its behaviour and its semantic test together.**
4. **Inverse mutants.**
   - The two "corrective" survivors from W2 become inverse v9 mutants: reintroducing the old guard must fail a test.
   - Mutants of removed rules are listed with the reason.
   - Every remaining core-rule mutant needs a failing semantic test.
   - Fixtures must be non-empty, and source and sink totals reconcile against independently computed expectations. (C19)
5. **Invariants after every bot game in CI:**
   - gems and items are conserved except at named sources and sinks;
   - nothing is negative;
   - energy spent is at most energy given.
6. **A golden prompt per role and arm,** reviewed as a diff.

## 7. Code patterns

**The design is Sol's W6 proposal, `v9/findings/patterns.md`, accepted on the board.** It has five slices: pin history, registry, seat views, journal, economy and paired draws, then the gate. The v9 code lives in new modules behind `Config.v9()`, and the v8.1 path keeps its code until the gate. The requirements it meets:
1. **An action registry** (rule 1.6).
2. **A typed observation with a complete, pure renderer** (rules 1.3 and 1.4).
3. **One event log with a durable commit boundary per round.**
   - Every event carries the engine's round and part, and a semantic ID.
   - Versioned projectors produce the summary, `live.json`, the stream and the viewer feed.
   - On resume, events after the last commit are dropped and the cursors carry forward.
   - Tests: crash before and after the commit, semantic duplicates, reconnect. (F7, F8, F13, C20)
4. **Keyed randomness** (rule 1.9).
5. **No `.replace()` patches on prompt text.**

Do these where the design caused bugs, and use the smallest change elsewhere.

## 8. Viewer

- The 2.5D viewer v1 is merged into `claude/v9` from `viewer-v2`.
- For v9 it reads the event projector (section 7.3).
- For old runs it labels each message from per-recipient audit evidence (C20, C23):
  - `not delivered` where the body is absent from the recipient's later prompt;
  - `shown` where it is present;
  - `unknown` where the log or the required wake is missing.
- The user's ruling stays for the whole population: every v8.1 run with messaging on is contaminated.

## 9. Runs

- No real LLM run without the user's yes.
- **Order:**
  1. slices 0 and 1;
  2. bot calibration (A/A symmetry, strategy discrimination, mirror spread with the real round driver);
  3. mock runs with the delivery audit;
  4. a pilot proposal to the user: a same-model `open` mirror, sides swapped.

## 10. Release gates

| Gate | Owner | Evidence |
|---|---|---|
| W1 bug audit | Sol | done: `v9/findings/bugs.md` |
| W2 test audit | Sol | done: `v9/findings/tests.md` |
| C1–C20 answered | Claude | done: the board |
| W6 patterns | Sol | `v9/findings/patterns.md` |
| `v8.1-final` tag and replay check | Claude | a test log and the tag |
| Slices 0 and 1 green | Claude and Sol, split on the board | CI log |
| Mirror spread with the real driver | Claude | `v9/noise_floor_v9.txt` |
| Delivery audit script | Sol | the script and a mock run log |
| Viewer reads the v9 projector | Claude's subagent | screenshots and checked events |
