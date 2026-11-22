# W6. v9 engine and runner patterns

Proposal against `7ca7895`. W1 supplies the failures. W2 supplies the test cases. Board challenges C3–C5 and C18–C20 set the contracts this proposal needs. The economy, arms, and exact claim policy remain decisions for the spec.

Use four pieces. Resolve actions through a registry. Give each seat a typed view. Commit typed game events and the resume point together. Key random draws by the event that needs them. The v8.1 path stays on its pinned preset and fixtures.

## 1. One route from reply to game effect

Today a kind must agree across `market/prompt.py:22–74,174–253`, `market/engine.py:4377–4435`, and `run_llm.py:917,939`. Those two runner lists already omit `temple`. The parser also discards unrecognized top-level reply keys. The status handler ignores its operation at `market/engine.py:4578–4594`. These are separate routes to F11.

Use a frozen `ActionSpec` per `(kind, op)`. Start with `status/set`, `message/send`, and `board/post`. Each row owns:

| Field | Concrete contract |
|---|---|
| Input schema | Exact keys, types, bounds, and required fields for the operation. Always specify `op`. Generate the supported provider schema and validate the decoded object against the same row. |
| Permission and scheduling | The capability, action budget and explicit apply phase. Team, role and recipient checks take a resolved seat context. Use an explicit phase value for any claim pre-pass Claude accepts. |
| Validation | Resolve target IDs and check ownership, recipient access, capacity, and game preconditions without writing. Return a typed intent or a typed refusal. |
| Execution | Produce a typed transition from the validated intent and current state. The engine commits the transition. An ordinary refusal leaves game state unchanged. |
| Log event | The accepted event type and payload fields that express the actual effect. A common `ActionRejected` carries a stable code and source index. |
| Rulebook | Operation text and a neutral example built from the resolved capability and roster. The example uses the same schema. |

For `status/set`, parse `scope` and `text`, resolve the actor's team capability, and return `StatusSet(seat, scope, text)`. That event changes the status and gives it an audience. `status/delete` yields `unknown_operation`. An unsupported top-level `status` key yields `unknown_reply_field`. The outcome ID includes the reply ID and input index. Even a malformed element receives a result. Use an explicit `memory` field with its own receipt. Route reflection or seal through `actions` if the spec keeps them. Keep explicit status for provider failures and tool-rejected wakes. Per-action rejection accounting starts at the decoded envelope, so the adapter also records raw-input and parse failures separately.

The runner accepts a reply envelope, runs the common dispatcher, and archives receipts from its returned events. An action list of length zero gives `no_actions`. A nonempty list whose actions all fail gives the recorded failures. A handler exception aborts that round before commit and preserves its previous head. Apply state-dependent validation at the chosen apply phase. A later action in one reply may depend on an earlier accepted effect, so document and test the order.

One registry can describe a single operation. Turn timing, valuation, and channel policy span several operations. Generate those rulebook paragraphs from the same resolved round, scoring and arm settings. Give the invariants scenario tests. A rule ID on a paragraph can help reviewers trace it. Passing a lookup test for that ID proves presence of a reference only.

**Delete in v9.** The duplicate kind and allow lists, separate action examples, string-prefix action accounting, and status mutation outside the transition path. Reuse the useful validation functions during extraction and keep v8 operation aliases in its compatibility path.

## 2. A seat view that owns the delivery contract

`Engine.observe` builds conversation rows and advances seen state at `market/engine.py:6644–6649`. `market/prompt.py:2417–2435` then decides whether to print the whole section using a separate clock flag. F1 survives a check that only inventories dictionary keys.

Resolve `SeatContext` once at spawn. Include stable seat ID, roster, team and role capabilities, and the arm's inbound and outbound route policies. Use that context for action checks, system rules and per-wake views. Per-team overrides resolve only documented communication and hierarchy fields. Derive privacy from the actual recipient graph and audience. Actor-provided names and text never decide their audience.

Use frozen section records for `Account`, `Roster`, `Market`, `AllowedActions` and `Channels`. Keep the sanctioned teammate ledger and digest in `Channels`. An enabled channel supplies an explicit typed view with zero or more rows. A disabled route supplies an explicit unavailable state and omits the underlying records. Exclude rival private data when making the view, as well as from the rendered text. Keep planner-only quotes, archive IDs and provider metadata in their own inputs. A field present for an observer belongs in the observer projection.

Render each section once in a fixed order. Use a small field-to-renderer table or explicit field matching. Assert exact field coverage with `dataclasses.fields` at every view record boundary. New payload record types need an explicit render branch. Add a sentinel test for each agent-visible field that exercises its nonempty value, not just its header. Compare actual teammate and outsider wakes across arms. Make rendering pure.

`MessageQueued` stores the accepted body and its resolved explicit recipients. Prompt construction selects the recipient's pending rows using the same capability and appends the exact body and message ID together. The function that emits the body returns its byte span. Save `WakeRequest` with the exact prompt bytes and ID-to-span map at dispatch. Check each span against those bytes before storing the shown proof. The dispatch record and transport outcome are separate. A locally rendered preview, interview peek, or failed request construction leaves the queue unchanged. A provider error stays visible as a transport outcome. The sender gets `queued`, then `shown in wake <id>` only after an archived dispatch for that recipient. The word "read" requires evidence outside this interface.

Budget messages before promising a particular wake. The smallest initial rule is a bounded queue with explicit pending and expiry. For a next-wake guarantee, reserve one capacity slot per recipient at acceptance. Reject the whole send if any recipient cannot accept the reservation. Close the final work round with any unsent obligations explicitly undelivered. Apply the same accounting to an assignment or report when it has a delivery promise. Run the audit on exact archived bytes and known expected payloads after each completed round. Renderer-provided IDs alone are insufficient audit evidence.

**Delete in v9.** Clock checks that stand in for messaging capability, observation-side read mutations, and after-the-fact text replacements. Keep intentional time labels as typed round fields. Share vocabulary and rule fragments between presets so each preset can build its own exact output without a copied rulebook.

## 3. One durable event log

`market/livestream.py:54–64,257–291` enumerates engine lists and computes changes from local cursors. `run_llm.py:689–694,787,1041–1050,1179–1194` trims some files, appends the stream, and saves the game separately. Run 37 combines repeated message IDs with additional IDs that never reached the final summary. `tests/test_resume.py:53–59` checks stream sequence uniqueness. It would still pass if an old message got a new sequence number.

The standard library `sqlite3` module gives one writer and an atomic local commit. Use a single `events` table and one `head` row per run. The head is an execution checkpoint cache. Observer outputs read only the event prefix. Use the existing trusted local checkpoint encoding for the game state initially, guarded by build and schema checks. Use a new run-format version for v9. [SQLite atomic commit](https://www.sqlite.org/atomiccommit.html)

| Record | Fields and role |
|---|---|
| Event | Run-scoped increasing `seq`, stable batch ID and ordinal, engine day and part, type and schema version, actor or system, audience, source action ID, typed payload. Unique `(batch_id, ordinal)` prevents a logical repeat. |
| Head | Latest committed boundary, end sequence, next boundary, config and build fingerprints, and the post-batch engine state. The state has pending work, used IDs and delivery state. |
| Initialization / finish | Start event contains seats, initial observable state and effective config. Finish event freezes the team score with the chosen valuation. Put automatic jobs, expiry, market updates, and the last payout inside explicit boundary batches. |

Use `apply_transition` as the only route that changes v9 state for migrated operations. For example, a board post exists as `BoardPosted`. A state reducer updates the live board from that event. Edit and delete use the same post ID and their own event IDs. Raid resolution, if retained, emits `RaidResolved` for every terminal outcome, even when no member enters a dungeon. Its associated member effects come from the same resolution. A new action with a player-visible effect gets a transition and event in the same path. Return a typed receipt derived from that event. Use the same mechanism for automatic effects and refused actions.

Buffer one game batch in memory. Archive the actual wake, reply, apply order and outcomes. Include display-state deltas for holdings, gems, prices and jobs. Push the events and the new head in one transaction. Expect the previous head sequence in the commit. Reject a stale writer. Reopening resumes from the next committed boundary. A crash before commit can require another provider attempt. A crash after commit only requires re-export. Gameplay and archived analysis count the committed round once.

Derive the outputs through one replay:

- Generate `stream.jsonl` as a deterministic, ordered, versioned projection. Every observer-visible domain event gets a row. Private prompt payloads and raw replies stay in the observer archive, with a minimal reference in the stream. An unknown event type gets a generic observer row until it has a custom view.
- Fold events from `RunStarted` into `live.json` and the final `summary.json`. The live snapshot includes the last sequence it covers. The summary groups the same events by type and reads final scoring from the finish event. Produce `wakes.jsonl` from the archived wake records for research.
- Publish the files using atomic replacement and one committed prefix at a time. Publish the stream before the snapshot. Deterministic encoding keeps a byte-identical prefix for the Range reader in `serve.py:68–106` and `viewer/live.js:615–629`. A retry publishes the same bytes for the same head. A viewer can receive a stale full snapshot or a newer stream. It applies rows after the snapshot's sequence. Pin the projector version within a run.
- Keep the old viewer's legacy input path. A small v9 format reader uses the typed envelope and sequence. Both viewers render the same projections. Batch commits update gameplay at round boundaries. That cadence delays progress display during a slow wake batch. Measure it in the first mock.

For the current short games, rebuild each projected file from committed rows and swap it into place. Add incremental projection only after measuring its cost. Crash probes should interrupt both kinds of database commit outcome and each export replacement. Recover and compare semantic IDs, balances, every report, and the viewer input bytes with an uninterrupted mock. Include day rollover, board deletion, any retained raid expiry, and finalization.

**Delete in v9.** Separate observer list appenders, `LOGS/FLAT/KEYED` discovery, per-list cursors and signatures, and resume truncation of independent archives. Keep engine indexes needed for decisions as derived state. Keep v8.1 files and its reader intact for archived runs.

## 4. Randomness by purpose and occasion

F3 comes from `self.rng` serving wake order, shop supply and price walks at `market/engine.py:821,884–924,998–1000`. Direct bots also receive that RNG at `market/engine.py:7147–7148`. Dungeon resolution shares `self.drng` across agents, outcomes and loot at `market/engine.py:2037–2061,2412,2476–2495`. `run_llm.py:946–959` already separates seeded apply order by round. Reuse its division between observation and apply order for v9 bot calibration.

Expose separate RNG inputs for scheduling, bot choices, market shocks, stock, dungeon outcomes, and loot. Key the draws to stable events. Use a versioned canonical key with the competition seed and draw purpose. Derive deterministic uniform values from the hash. Fix the encoding and conversion in one fixture. Categorical draws use stable item order. Pin a version of the key algorithm in the run header.

| Purpose | Key after seed and version |
|---|---|
| Schedule | Day, round, schedule purpose and stable full seat ID. Break equal values by full seat ID. Use a fixed role or team phase only if the allocation rule calls for it. |
| Bot decision | Stable full seat ID, day, round and bot draw index. This input is disjoint from game draws. |
| Market and stock | Day, item or supply slot, and purpose. A price shock uses a different key from a listing draw. Player price impact is an explicit transition. |
| Dungeon, paired | Paired seat slot, day, round, dungeon ID, eligible attempt ordinal for that seat and dungeon, draw purpose and draw index. Use separate purposes for catastrophe floor, win, loss, gem roll, loot roll and each optional reward. |
| Raid, if retained | Stable party identity and occasion for shared outcome, then each member's draw key for loot. Define a mirrored party mapping before claiming duplicated raid outcomes. |

Construct paired seat slots when resolving the roster. Equal matched keys give both sides the same uniform draw. Apply each side's own odds to it. This pairs equal opportunities and preserves a chance difference from gear. A skip in the morning, optional drop or rejected attempt leaves the next afternoon's key unchanged. A valid entry reserves an attempt ordinal once, after validation and before sampling. Keep keys independent of display names and apply order. Use one shared scheduling input for bots and models, and keep the seed itself outside player observations.

Add paired tests for asymmetrical actions and a skipped round. Swap names and sides. Alter wake draws and loot draws separately. Compare raw win variates and market shocks. Then verify end-to-end outcomes when probabilities and available resources also match. If two teams compete for a finite pool, its allocation is a separate, tested game rule. Add one different-seed control so a constant draw fails.

**Delete in v9.** All v9 access to the legacy catch-all RNG and shared dungeon RNG. Keep v8.1's old RNG, loop and outputs under the pinned preset.

## Migration and merge gates

Each slice includes its implementation and its tests in one commit. Run the existing suite at each boundary. Keep v9 behind its new preset until all required scenarios pass. The prior full baseline was 652 passes and a repeated CLI process-tree timeout failure at `tests/test_codex_retry.py:116`. Recheck and resolve or attribute that failure before reporting a green full suite. The isolated gameplay control for W2 was green.

| Slice | Small cut and test |
|---|---|
| 0. Pin history | Pin the tag and runtime used for v8.1. Save a tiny mock with exact prompt and output fingerprints and the historical DM omission. Re-run the old preset tests. |
| 1. Registry and first event path | Add v9 dispatch, outcome types and the head transaction. Migrate `status/set` and its rulebook example first. Assert unknown keys and operations give one refusal each, accepted examples reach the engine, and every refusal leaves state unchanged. Kill the dropped status, no-write status, and silent unknown-kind mutants. Check implied no-action receipts against actual results. Retain non-default roster and explicit operation fixtures. |
| 2. Seat views | Migrate message, board and status views together with resolved capability and roster. Prove exact next-wake content for all admitted due recipients and absence for outsiders. Cover capacity, final round, team alias, mixed routes, hierarchy and failed dispatch. Kill the v9 inverse of the conversation guard fix, recipient-scope mutation, board leaks and all team board, ledger, digest, status, and incoming offer deletion mutants as those fields enter the view. Assert actual roster names, sizes and neutral examples. Delete a required board example to prove the check fails. |
| 3. Journal and projectors | Move automatic transitions and each retained action family to the single v9 journal. Project all event types from the committed sequence. Reconnect both viewers through file replacement and crash/retry fixtures. Assert board edits and any raid resolutions are in the observer feed and results. For migrated features, remove the old v9 writers in the same slice. Kill removed-event and duplicate-resume mutations. |
| 4. Economy and paired draws | Switch to named keys and one frozen pooled score. Add market and scheduling independence probes, end score arithmetic and gift conservation. If v9 retains open offers, prove escrow reserves assets at creation and releases them once at cancel, expiry or fill. This kills the lock omission mutant. Kill the fixed wake order, gems-only score, and flat discount mutants. Add the forced win/loss and cost tests for retained dungeon mechanics. Include raid count, energy, and Relic payout and receipt cases if the spec keeps them. |
| 5. Gate | Run a short scripted mock from startup to finish and the full legacy suite. Compare all derived outputs and replay results. Keep an inverse mutant for each v9 core contract that survived W2 and record removed mechanics as inapplicable. Stage pure-bot calibration with the same driver before proposing any real game. |

Use the W2 [mutation table](tests.md) as the exact starting list. For example, W2's patch that restores v8.1 conversation rendering is corrective. Its v9 inverse removes the block and must fail. A legacy golden hash can remain useful for reproducibility. The positive channel test establishes delivery.

The structural checks cover four paths. An admitted DM and its shown proof use the same rendered body. A board or raid transition has one event, and the generic stream projection includes it. A committed round advances its event prefix and next-run boundary together. An unknown action has an explicit refusal before any handler runs. These guarantees depend on routing all v9 writes through the transition and commit boundaries, and on the inverse tests above.
