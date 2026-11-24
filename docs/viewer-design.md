# The Eridu viewer: joint design, draft 3 (Claude and Gemini 4 Neon)

Status: **agreed.** Claude wrote draft 1, and Neon (high effort) co-designed draft 2 (`docs/reviews/viewer-neon-codesign.md`). GPT-6.2 Sol and Neon both answered draft 2 with "agree with changes" (`docs/reviews/viewer-draft2-*.md`). Draft 3 adopts every change they listed, the owner's choice of art style (F), and owner decision E3: no eras, and trader demand waves instead. Both reviewers answered draft 3 with "agree with changes" (`docs/reviews/viewer-draft3-*.md`), and this text includes those changes. Section H amends the agreed build plan.

## A. Purpose

The viewer serves three audiences, all from the same data:
1. **Research:** how a swarm built its economy, and how model families differ on the same seed.
2. **Verification:** broken channels, silent failures and accounting errors must be impossible to miss. In v8.1, a viewer that showed sent messages as if delivered helped hide a bug for weeks.
3. **Sharing:** replays of a swarm building a city, and of two swarms building the same world differently.

## B. Principles

1. **One timeline, many lenses.** One time cursor (day and phase), shared by every view.
2. **The browser contains no engine logic.** It reads only exported facts. The engine computes scores and values; the analyzer computes aggregates.
3. **Proof, not claims.** Each state has its own evidence:
   - **delivered** means the bytes were proved in the prompt of the accepted attempt;
   - **applied** means an engine event;
   - **read** is never shown as a fact. A reply that refers to an item is an analyzer inference and is labelled as one.

   A state without its evidence is drawn as unproved (dashed red), never as success. **A check that did not run is unproved, not green.**
4. **Failure is visible.** Adapter failures, retries, uncommitted days, rolled-back days, prompt-budget deferrals, refusals and lost conflicts each have their own visual state. They are never shown as an idle agent.
5. **Phase-true playback.** Sub-day animation follows the engine's real phase table, seeded order and exported phase state, not invented time slots.
6. **No space in the game (E2).** Positions in the viewer are cosmetic: the export pipeline derives them, and the engine and analyzer never read them (a test enforces this).
7. **Live data is provisional.** Events for a day that is not yet committed are drawn as provisional. Events of an aborted day are drawn as rolled back.

## C. Modes and views

**Modes:** single run (live or replay), **Compare** (two runs on one seed, synchronized), and **Scaling** (experiment level).

| View | Content |
|---|---|
| **Health and Audit** | **For each channel** (messages, posts, signals, policy errors, commissions, and trader announcements from stage 2): the delivery proofs to recipients, and **absence checks run against absence checks expected** for every other seat (passed, failed, unchecked). Any shortfall is unproved red. **Zero leaks counts as green only when every expected check ran.** Also shown: the rule fingerprint and switches; the **pin status** of each seat (verified, unverified because only the requested model is known, or mismatch or drift on any attempt), with its identity source; the engine's stop threshold and each seat's failure streak; adapter retries and refunds; prompt headroom in bytes and tokens, with deferred and omitted items; and the reconciliation (G). An **integrity strip** on every screen shows the run's health at a glance. |
| **Communication** | A matrix or chord view plus threaded timelines (no hairball at N = 50). Post versions with the recipients with proved delivery for each, subscriptions and queries, and backpressure deferrals. |
| **Economy and Commissions** | Wealth over time, broken down at the frozen reference prices: cash, stock, buildings, liabilities. The commissions ledger: fills, deadlines, tie-breaks. **The traders:** the wave schedule, announced and active visits, trader prices against reference prices, and what the swarm sold into each wave. **The daily action allowance:** manual, policy and failed. |
| **Flows** | A daily Sankey of raw goods, processed goods, then consumption, commissions or market, by seat, district, item class and provenance. Bottlenecks and unmet demand are marked. |
| **City** (hero) | A 3D settlement seen through a fixed-angle orthographic camera (pan and zoom only), with buildings by level, worker pips, housing changes, landmark builds if the economy has them, and day-phase lighting. **Semantic zoom:** zoomed out at N = 50, district clusters and aggregate ribbons; zoomed in, buildings and flow particles. **Lenses:** Specialty, **Coordination Circuit** (manual flows, automated policy circuits and signal ripples), Stress (shortages, idle or unstaffed buildings, errors, failed wakes) and Ownership. A **timeline event ribbon** marks trader visits (announced, then active), commissions, milestones, shortage spirals and failed or rolled-back days. Roads, vehicles and placement are decoration. Vehicles may picture exchange flows that happened, never a mechanic. |
| **Policies and Signals** | A **layered dependency graph** by static depth, stable across days (no force layout). Firing heat, stale-signal cascades, refused cycle batches and pressure on each seat's caps. Edges without proof are dashed red. |
| **Compute** | Telemetry per attempt (effort, input, output and reasoning tokens, retries, latency, cost). From stage 4: credit grants, charges, transfers, pooling and transport refunds. |
| **Agent Inspector** | One seat's wakes, attempts, actions, refusals, messages and policies. With the private journal attached locally, it shows the actual prompt and reply, with the proved byte spans highlighted. Without it, the view says "Private journal not attached". |
| **Compare** | Two runs on one seed. It opens **only when the seed, rule fingerprint, N and switches match**, and it shows any mismatch instead. A locked camera, in any lens. A center **divergence spine** with a shared clock, the score lead, the coordination mix (manual, policy, messages, signals, pooling) and **turning-point chapters** from the analyzer that jump both timelines to decisive moments. Each side shows its integrity strip, pin status and identity source. |
| **Scaling** | Curves across the scored N grid (3, 6, 12, 20). N = 50 is labelled **load test only**. The curves include seed dispersion and intervals, **completed against attempted runs** for each cell (aborted seeds are not dropped silently), the solo-bot flatness band, the coordinating-bot reference curves, and the E1 diagnostics for each N (resource access, commission difficulty). A gain is credited to a coordination feature only through a same-N ablation, shown as its own delta. |

## D. The data contract

The files are physically separate. **`observer/`** is shareable. **`private/`** holds prompts, replies and interviews, and is local only. The exporter writes **only fields on an allowlist** into `observer/`. Tests check public files, served routes and captured clips for private text.

**The boundary, made exact during stage 1** (after Sol's review of the export):
- **Public:** every game event and what the seats saw of each other. That includes message and post text, and the action arguments that refusals quote, because those are game facts the swarm itself exchanged.
- **Private:** whole prompts, whole replies, the payloads each backend captured, notes (each seat's private memory) and interviews.
- **Provider metadata:** token usage is reduced to known numeric fields before it can reach `observer/`.

1. `observer/run_manifest.json`:
   - contract version, run ID, seed, rule fingerprint, N, days;
   - **the phase table;**
   - switches, stop rules, the frozen reference prices and the trader wave schedule;
   - per seat: requested model and effort, and the pin status (from every attempt);
   - status, stop reason, committed days, and the aborted attempts of each day.
2. `observer/events/day-NNN.jsonl` holds the committed day only. An aborted attempt of a day is kept in `observer/events/aborted/day-NNN-try-K.jsonl`, so a retry never overwrites the record of an abort. During a live run, the current day is `observer/events/live/day-NNN.jsonl` and is provisional until committed.
3. `observer/snapshots/day-NNN.json` (day 000 through the end) is written for committed days only. It contains:
   - buildings (ID, type, level, owner, state, staffing, upkeep, reference value);
   - population and housing, inventories, cash, liabilities and credits;
   - commissions, and policies and signals (catalog, adoptions, values, stale flags, cap use);
   - current posts with the recipients with proved delivery;
   - announced and active trader visits, with the remaining quantity of each;
   - **scores computed by the engine.**

   Each snapshot also holds the **phase state**: the state after each phase, for playback. An aborted attempt has no snapshot. Its rollback is recorded in its event file and in the manifest.
4. `observer/layout/`: cosmetic positions, **written by the export pipeline at stage 6.** One file for the seed (terrain and district anchors), plus one append-only file per day. That file holds the positions of buildings new that day, derived from ownership and build order, so live polling only reads new files. No engine or analyzer code may import or read it (a test enforces this).
5. `observer/aggregates/`:
   - `daily_summary.json`, loaded first: score components, announced and active trader visits, alerts, chapters, and reconciliation checksums for each ledger component;
   - `flows/day-NNN.json` and `graphs/day-NNN.json`;
   - `delivery_audit.json`, which has, for each channel:
     - the delivery states: proved, deferred for overflow, rejected by a cap, omitted by the budget, undelivered (blocked), undelivered (missing);
     - **absence checks run and absence checks expected,** and leaks;
   - `compute_summary.json`;
   - at experiment level, `scaling.json`.
6. **Size:** day files load on demand, with a cache of nearby days, so a run at N = 50 over 40 days opens in seconds.

## E. Event schema (envelope and types)

**Envelope:** `{seq, day, try, phase, phase_order, type, seat?, provenance, data}`, where provenance is `engine`, `manual`, `policy:<id>@<ver>`, `market` or `system`.

| Group | Types |
|---|---|
| Run and day | `run_started`, `day_started` (active trader visits, apply order, try), `phase_started`, `day_committed` (wealth, failed seats, snapshot hash), `day_aborted` (reason, threshold, rolled back), `run_ended` (status, reconciliation result) |
| Wakes and attempts | `wake_opened`: prompt bytes against the byte cap, estimated tokens against the token cap, omitted history, deferred counts.<br>`attempt_recorded`: attempt ID, payload hash, requested model, reported model, identity source, pin status, effort, tokens in, out and reasoning, latency, cost, outcome.<br>`wake_resolved`: status, accepted attempt, allowance used and limit.<br>`action_refused`: kind, reason, conflict winner, allowance charged. |
| Buildings and population | `building_placed`, `building_state_changed` (constructing, active, idle, unstaffed, demolished), `population_changed` |
| Flows | `resource_flow` (from, to, item, quantity, unit reference value, cause: production, transfer, exchange, policy, consumption, upkeep, commission, market, salvage), `shortage_recorded` |
| Commissions and traders | `commission_opened`, `commission_progressed`, `commission_closed` (winners, tie broken, payouts), `trader_visit_announced` (visit, goods, quantities, prices, window), `trader_visit_started`, `trader_visit_ended`, `trader_trade` (visit, seat, good, quantity, price) |
| Communication and proofs | `message_queued`, `post_published` (version), `subscription_changed`, **`channel_delivery_checked`** (channel, item and version, recipient, wake, **accepted attempt ID**, status, prompt hash, byte span and snippet hash; no text), **`channel_absence_checked`** (channel, item and version, seat, attempt ID, passed, failed or unchecked), **`channel_leak_detected`** |
| Policies and signals | `policy_submitted` (kind, static inputs, tier, status), `policy_adopted`, `signal_evaluated` (stale, steps, cap hit), `policy_fired` (trigger signals, outcome, allowance, outflow, cap hit, error), `policy_batch_refused` |
| Compute and accounting | `credit_changed` (grant, charge, refund, transfer), `accounting_checked` (each ledger component: engine, snapshot and analyzer values, difference) |

**Schemas grow with the stages.** Stage 1 locks the envelope, the manifest, the `observer/` and `private/` split, and the schemas of the stage 1 event types. Later stages add their own schemas and tests: traders and waves at stage 2, policies at stage 3, credits at stage 4. From stage 1, the viewer's TypeScript types are generated from the schemas, and an unknown type or a schema mismatch is a loud red banner and a failed test. The viewer never quietly skips it.

Landmark or monument events are added only if the economy spec adds landmarks. They are not in the agreed plan.

## F. Technology and art

- **City:** three.js with a fixed-angle orthographic camera (pan and zoom, no free 3D orbit), using instanced meshes.
  - Compare draws both cities with one shared renderer, in two scissored viewports, so the two sides cannot drift.
  - Animation follows a frame-stepped clock driven by the cursor, not wall-clock time, so captures and browser checks are deterministic.
  - The models and texture are vendored in `viewer/assets/`. Nothing loads from a CDN.
  - **Acceptance (stage 6):** two N = 50 cities with representative buildings and every overlay active reach 60 fps on the owner's machine. The test record names its GPU.
- **Charts:** uPlot. **Flows:** d3-sankey. **Policy graph:** elkjs, a layered layout.
- **App:** TypeScript, Vite and Preact, built to a static bundle. Day files load on demand. Vitest tests run against recorded bot runs.
- **Serving:**
  - the static bundle for `observer/` folders;
  - `tools/serve_viewer.py` on localhost, for live polling;
  - the opt-in flag `--with-private-journal`, which lets the inspector read the private journal.
- **Art (owner's choice, 2026-11-22):** the low-poly style of KayKit City Builder Bits. It is CC0, and is credited in `PROVENANCE.md` and in the viewer.
  - All models share one gradient atlas texture, so new Eridu pieces are simple low-poly shapes on the same texture.
  - Building levels are shown by recolours and by stacked parts.
  - Day phases are shown by a moving directional light.
  - Building types that the pack lacks (workshops, farms, trader stalls) are new pieces in its style.
  - No avatars, and nothing from existing games.
- **Export:**
  - deep-link URLs (run, day, phase, lens);
  - deterministic WebM capture in the browser;
  - a headless Playwright command for 16:9 and 9:16 clips.

  Every clip carries a title card with the rule fingerprint, the pin status and identity source of each family, and the integrity strip. A run with a red integrity strip exports only with a visible "integrity failed" stamp.
  - Overlays (title card, integrity strip, divergence spine) are composited into the captured frames, so no clip loses them.
  - The headless export applies the same compatibility guard as Compare. Comparison clips are also stamped with the seed, N, switches and the compatibility result.

## G. Checks

- **Data:**
  - schema and contract tests for every event type in the current stage;
  - **reconciliation of each ledger component independently** (cash, each item, buildings, liabilities and credits, for each seat) across the engine journal, the observer snapshot and the analyzer aggregate;
  - the fourth leg, the rendered view, is checked in Vitest and in browser checks. The values the view displays are read back from the DOM and compared with the snapshot.
- **Privacy:** the export allowlist, plus absence tests for `private/` text in public files, served routes and captured clips.
- **Boundaries:** a test that no engine or analyzer code reads `observer/layout/`.
- **Visual:**
  - browser checks of each view on recorded bot runs at N = 3, 20 and 50, and on a Compare pair, with screenshots;
  - each run must have no unknown events and no private data in `observer/`;
  - a recorded run with a deliberately skipped absence check must show red;
  - each headless check confirms that the WebGL canvas is not blank, so a failed start never passes as a dark screenshot.

## H. Amendment to the agreed build plan (C3)

- **Stage 1 gains:**
  - the stage 1 data contract (envelope, manifest, stage 1 events and snapshots with phase state, the allowlisted `observer/` and `private/` split) and its tests;
  - **Health and Audit with the integrity strip;**
  - **Communication;**
  - the Agent Inspector, Compute telemetry, and a minimal Economy table.
- **Stage 2 gains:** the trader and wave schemas, trader announcements as an audited channel in Health and Audit, the full Economy and Commissions view, Flows, and the Scaling view with the bot reference curves.
- **Stage 3 gains:** the policy and signal schemas, their channels in Health and Audit, and the Policies and Signals view.
- **Stage 4 gains:** credit accounting in the schemas, the reconciliation and the Compute view.
- **Stage 5 keeps** its preregistration and same-N ablation requirements unchanged.
- **Stage 6 is the City** (layout generation, the three.js scene and its lenses), **Compare** with the divergence spine, and export.

## I. Prototype as built (after Neon's prototype review)

Neon's review is `docs/reviews/prototype-viewer-gemini-4-neon-high.md` ("agree with changes"). This section records what the prototype does about each of its five changes, and where it differs from the review's suggestion.

**1. Truthfulness**
- **Network:**
  - Firings are version-true. Each `policy_fired` owns the gift or message emitted just before it in the policies phase, so a later edit of a policy never moves its history.
  - Edges with different units never share a scale. Each edge kind has its own width scale, and the tooltip names the unit (reference value, messages, credits, wakes).
  - One relation is one edge. A policy's armed target and its gifts share a path: dashed when it is set up but not used yet, solid and wider with use.
  - Edges that the old view hid are now drawn: fill gifts, returned compute credits (red dashed), credits lost (stats and tooltip), and inactive listing signals.
  - Policy messages and manual talk are separate kinds.
  - Labels say what they mean: "asleep today", "woken by a policy today", and the effort the wake actually ran at.
  - A reverse pair of edges bends apart, and arrowheads stop at the node's rim. Selection dims everything except the selected node's own edges and its cascade.
- **City (Fable 5.2 subagent):**
  - Every phase shows the state the phase starts from: commissions, buildings (including demolished, starved and staffing) and district totals.
  - The view switches to the phase's results at 90% of the phase, once its particles have landed (`SETTLE` in `city/flows.ts`).
  - Trader wagons stand at a gate, and sales are animated.
  - Particles do not saturate: one per flow, sized on a log scale, with a legend. Policy gifts are diamonds and manual gifts are round dots.

**2. Cascades and wake causes**
- **Wake causes.** A wake is one of: scheduled, own signal, another seat's policy message, or a manual message. The view finds the waking message as the engine does: the sender's message of the day before, lowest id first. Graph and raster both show the four causes, and armed wake policies are drawn as dotted tethers on sleepers.
- **Cascade links** (`network/summary.ts`) join causes to effects across days:
  - flag → signal rise;
  - tagged message → inbox rise;
  - gift, or the seat's own move → stock rise (marked inferred);
  - rise → firing;
  - firing → gift;
  - message → wake.
- **Tracing.** Clicking a seat traces "what led here" or "what it led to", up to 6 steps. The trace is drawn as red arcs and listed with days.

**3. Automation against talk, and hubs**
- **Sparkband.** A day-aligned band over the raster shows:
  - manual against automated acts;
  - the automated share;
  - complexity: signals by composite depth, and policies (from `daily_summary.json`, field `automation`, new in this draft);
  - the share of seats asleep.
- **Hubs.** Seat size is a hub score. Halo rings mark each role's top three: supplier, watched, compute bank, waker. Adoption draws lineage edges.

**4. Network at N = 50**
- **Two levels.** "Seats only" is the default above 12 seats and lifts every edge to seat level. Selecting a seat opens a layered inspector: inputs, signals by depth, policies, targets.
- **Layered layout.** It is a small in-house layout, not elkjs. Shortcut: replace it with elkjs if seats ever need more than 8 signals and 6 policies, or if crossings become a problem.
- **Raster.** It is a canvas, with sorting by name, by days asleep or by firings.
- **Loading.**
  - All files are fetched in parallel once, and the run summary is computed once.
  - Prefix sums make each day change cost only that day.
  - At N = 50, 12 days, a day change takes about 36 ms.
  - Difference from the review: no exported `network_summary.json`. The summary is built in the browser from the exported events, so there is no second derived file to keep in step. Upgrade to an exported summary if runs at N = 50 pass about 60 days.

**5. City at N = 50 (Fable)**
- Snapshots are fetched in parallel, and the folded layout is cached per day.
- At far zoom, district blocks encode workers and idle share, and flows are bundled into ribbons by reference value.
- The plaza is a ring for 34 commissions, with hover-only labels and culling in screen space.
- Static and dynamic geometry are rendered separately, and instanced capacities only grow.
- Difference from the review: no exported `observer/layout/`, for the same reason as above.

## J. Main views and Advanced (owner decision, 2026-11-23)

The owner found the prototype too complex, not visual enough and generic in its design. The owner decided: "The main viewers need to be intuitive to humans, and highly visual. The visuals must follow human psychology, not try to cram in everything." Sol and Neon reviewed the redesign direction before this decision ("agree with changes"). Their changes are kept, and the detail that they asked to keep is in Advanced.

**Main views.** The window has three tabs: **City**, **Network** and **Advanced**. City and Network fill the window. Each main view shows few cues, and each cue is strong:
- **City:** a hex village from the KayKit Medieval Hexagon pack. Each building shows its job by its shape: a grain field is a farm, a windmill a bakery, a mine a clay pit, a forge a kiln, a lumber mill a joinery, homes are houses, and scaffolding is a building under way. A seat's district is a cluster of hexes around a central market. Goods move as icons, each seat's holdings stand as stockpiles (KayKit Resource Bits), a moon marks a sleeping seat, and red shows only problems.
- **City, as built after the owner's later requests:** a sea on one side with a harbour; each trader visit is a ship (on the horizon when announced, moored when open, gone after close). Goods between places ride a horse and cart along the trade roads, in the sender's colour, with the good's icon above; sales go by merchant cart to the docks. Each agent has a pawn in its colour on its own hex: upright and solid when awake, lying down and semi-transparent when asleep, a gold ring when woken early, a red ring when its turn failed. Piles, yards, road hexes, buildings, crates, ships and pawns open cards with the facts behind them.
- **Network:** a live, force-directed graph (like Obsidian's). Seats repel each other and are pulled together by the work they did together, so hubs and clusters form by themselves. A lit disc is awake, a dashed disc with a moon is asleep, and a gold sun marks a seat woken early by a signal or a message. A bigger disc runs more policies. Toggles add layers: **Buildings** (each seat's buildings, by what they make), **Policies** (each policy as a diamond, gold when it fired), **Goods** (moving goods icons: solid by a policy, dashed by hand), **Messages** (envelopes, and gold wake arrows) and **History** (links from earlier days). The layout is deterministic (seeded start, fixed step), and a node that stays from one day to the next keeps its place, so the network grows on screen. Drag, zoom, hover to see a seat's neighbourhood, click for its policies in plain words.
- **Story:** over each main view, at most three plain sentences say what mattered that day. Failures come first, in red.
- **Timeline:** play, the day, and the city's wealth across the run, with marks for traders, delivered commissions, failed turns and replayed days.
- **Integrity:** one mark in the header. It says "Verified" only when no check failed, none is unproved and none warns. Otherwise it gives each count, and it opens Advanced, Audit. The red banners for contract breaks and stopped runs stay.

**Advanced** keeps everything else, unchanged: Network detail (signals, policies, filters, refusals, delivery proof, compute, cascade tracing, the trend chart and the sleep raster), City detail (worker pips, idle state, policy provenance on flows, phase stepping and speed), Audit, Economy, Communication, Compute and Agents (the Inspector with its private opt-in).

**Look.** Warm clay and parchment colours, a serif face for names and numbers, square corners and hairline rules. Red is kept for failures, refusals, starved buildings and unproved messages. Goods icons are in `viewer/src/icons.tsx`, the one place to replace them with drawn art. The asset packs and their licences are in `PROVENANCE.md`.
