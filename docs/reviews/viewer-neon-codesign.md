Here is my co-design response to [viewer-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/viewer-design.md), grounded in [build-plan.md](file:///C:/Users/astro/Desktop/Eridu/docs/build-plan.md), [lessons.md](file:///C:/Users/astro/Desktop/Eridu/docs/lessons.md), and the legacy viewer in [data.js](file:///C:/Users/astro/Desktop/Eridu/viewer/data.js) and [app.js](file:///C:/Users/astro/Desktop/Eridu/viewer/app.js).

---

### Answers to Section G

#### 1. What would you change, add or cut in the views?

- **Add a `Health & Audit` view + persistent Integrity Strip (Stage 1):** Verification is Audience #2, yet has no dedicated view. Surface rule fingerprint and active switches, model pin + `identity_source` per seat, stop-rule proximity (failed seats vs. `max(2, 10% N)` and 3-day consecutive-failure counter), adapter retries/refunds, prompt-ceiling headroom and overflow/deferred markers, 3-way accounting reconciliation, and **universal channel delivery + absence audits** (messages, posts, signals, policy errors).
- **Split `Scores and scaling` into three distinct scopes:**
  1. **`Economy & Commissions` (single-run view):** wealth trajectory decomposed by the frozen reference price table (cash, raw/processed stock, completed buildings, stranded era assets, liabilities), daily **action-allowance breakdown** (manual vs. policy vs. failed actions—critical per B7), and an active **Commissions & Market** ledger (partial fills, deadlines, tie-breaks, missed payouts).
  2. **`Compare` (top-level mode, not a tab inside Scores):** synchronized side-by-side playback of two runs on the same seed across *any* lens (Dual City, Delta Wealth, Coordination Profile, Divergence Chapters).
  3. **`Scaling` (experiment-level view):** multi-run N-grid curves (`3, 6, 12, 20, 50`) with solo-bot flatness tolerance bands, coordinating-bot references, and same-N ablation deltas.
- **Upgrade `City` for N = 20 and N = 50 legibility:**
  - Drop "each agent's district in its own colour" as the default—50 distinct hues become unreadable confetti. Replace with a cohesive architectural palette plus switchable **City Lenses**: *Specialty/Role*, *Coordination Circuit* (manual flows vs. automated policy circuits vs. signal beacons), *Stress/Health* (shortages, idle/unstaffed buildings, policy errors, failed wakes), and *District Ownership* (subtle tints + crisp hover/select highlight).
  - Add **semantic zoom (LOD)**: zoomed-out N = 50 shows district clusters, aggregated inter-district ribbons, monument progress, and error beacons; zoomed-in reveals individual building levels, worker pips, and flow particles.
  - Add a **Timeline Event Ribbon** above the scrubber (evolving `drawStrip()` from [app.js](file:///C:/Users/astro/Desktop/Eridu/viewer/app.js#L340-L357)) marking era transitions, commissions, monument milestones, shortage spirals, policy errors, and failed/aborted days as clickable jump-markers.
- **Upgrade `Policies and signals` and `Communication`:**
  - `Policies and signals` must use a **layered DAG layout** (by static dependency depth, stable across days), not a force layout, and highlight stale-signal propagation cascades, cycle-refusal batches, and per-seat cap pressure (steps, memory, state, daily firings, gross outflow).
  - `Communication` must show both messages and **single-writer versioned posts** (with version history, subscriptions/queries, and backpressure/overflow deferrals), using a **matrix/chord + threaded timeline** rather than a hairball force graph at N = 50.
- **Keep `Compute` active from Stage 1:** Even before Stage 4 compute budgets, show attempt telemetry (effort, input/output/reasoning tokens, retries, latency, cost USD) logged from Stage 1, then unlock credit-pooling transfers and transport-refund views in Stage 4.
- **Cut / defer:**
  - Cut walking robot avatars from the old viewer ([app.js](file:///C:/Users/astro/Desktop/Eridu/viewer/app.js#L83-L113)); animate resource flows, construction pulses, and policy/signal arcs instead.
  - Cut free 3D orbit cameras (keep crisp orthographic isometric pan/zoom so labels and side-by-side framing stay aligned).
  - Defer heavy in-browser GIF transcoding; use deterministic frame-stepped WebM (`MediaRecorder`) in-browser plus a headless Playwright frame-dump command for crisp MP4/GIF marketing exports.

#### 2. What exactly must the data contract hold for every view to be possible without engine logic in the browser?

The old viewer ([data.js](file:///C:/Users/astro/Desktop/Eridu/viewer/data.js#L162), [data.js](file:///C:/Users/astro/Desktop/Eridu/viewer/data.js#L246), [data.js](file:///C:/Users/astro/Desktop/Eridu/viewer/data.js#L390-L407)) drifted into engine logic by inferring delivery from config flags, summing final scores, hashing dungeon coordinates, and replaying board history from day 0. To guarantee zero engine logic in the browser, the contract needs **six strict layers**, split physically between shareable `observer/` and local-only `private/`:

1. **`observer/run_manifest.json`:** `contract_version`, `run_id`, `seed`, `rule_fingerprint`, `n_seats`, `max_days`, `phase_table` (ordered phase IDs + labels—never hardcoded in JS), `switches` (eras, market, policy tiers, compute budgets), `stop_rules`, `reference_prices` (frozen per-seed price table), `eras_meta`, `seats` (`seat_id`, `district_id`, `requested_model`, `requested_effort`, `reported_model`, `identity_source`, `pin_verified`), `status`, `stop_reason`, `committed_days`, `aborted_days`.
2. **`observer/events/day-NNN.jsonl` (partitioned by day; Range-polled for the active day in live mode):** Every committed *and* failed/aborted day's canonical events (schema below), including exact `phase` and `phase_order` (seeded conflict order), `provenance`, per-attempt telemetry, action-allowance consumption, refusal reasons, and **journal-proved byte-span delivery/absence checks for every channel** (messages, posts, signals, policy errors, commissions).
3. **`observer/snapshots/day-NNN.json` (day `000` opening state through final day):** Complete authoritative state at day close: `buildings` (with `id`, `type`, `level`, `owner`, `district_id`, `pos: [x,y]`, `status`, `workers_assigned/needed`, `upkeep_met`, `ref_value`), `housing_pop`, `inventories` (items, cash, liabilities, credits), `commissions`, `monuments`, `policies_and_signals` (catalog, adoptions, current values, stale flags, cap usage), `posts_and_subscriptions` (current post versions + proved readers + active queries), and `scores` (already valued by the engine at the frozen reference price table—browser never computes wealth).
4. **`observer/layout/seed-<seed>.json` + explicit coordinates in `building_placed`/snapshots:** Because B2 specifies **no plot or slot limits**, a seed layout written once *cannot* pre-position every building. Instead, `seed-<seed>.json` holds deterministic world geometry, terrain/canals, shared hubs (market, commission hall, monument plaza), and district anchor regions; the exporter assigns deterministic unbounded-growth coordinates (`pos: [x, y]`, e.g., spiral/ring expansion) as buildings are placed and writes them into `building_placed` and every snapshot.
5. **`observer/aggregates/` (precomputed in Python by the analyzer):**
   - `daily_summary.json` (loaded upfront for instant timeline/charts/ribbon across 40 days without downloading 40 day files): daily score components, era, alerts, chapter callouts, and reconciliation checksums.
   - `flows/day-NNN.json`: pre-aggregated Sankey graphs (by seat, district, item class, provenance) + tagged bottlenecks and unmet demand.
   - `graphs/day-NNN.json`: pre-laid-out or depth-tagged policy/signal dependency DAGs + stale cascades + firing counts.
   - `delivery_audit.json`: channel-by-channel proof matrix (`proved`, `deferred_overflow`, `rejected_cap`, `omitted_by_budget`, `undelivered_missing`, `leaks_detected`).
   - `compute_summary.json`: daily effort/token/cost heatmap data, retry counts, credit transfer edges.
   - `../experiment/scaling.json` (experiment root): N-grid curves, bot reference curves + flatness bands, same-N ablations, paired-seed compare index.
6. **`private/` local inspection boundary (never inside `observer/`):** Raw prompts, replies, and interviews remain in `private/`. Public `channel_delivery_checked` events store only `{wake_id, byte_start, byte_end, prompt_sha256, snippet_sha256}`—zero prompt text. When opened via a localhost-only dev server with `--with-private-journal` (or File System Access API), the Agent Inspector fetches raw prompt/reply text and highlights the exact verified byte spans; in shared static exports, it cleanly shows `"Private journal not attached"`.

#### 3. Which technology would you choose, and why?

- **City canvas: PixiJS v8 (WebGL2/WebGPU 2D orthographic isometric)** — strongly agree with Claude over Three.js. It batches thousands of isometric sprites, flow pulses, and district overlays in a few draw calls at 60fps, which is essential when rendering **two N = 50 cities simultaneously** in Compare mode. Procedural 2D vector/canvas isometric art also looks far sharper and faster to author than ad-hoc low-poly 3D meshes.
- **Charts, Sankey, DAGs:**
  - **uPlot** (or **Observable Plot**) for time-series wealth decompositions, scaling curves with confidence/tolerance bands, and N=50×40-day compute heatmaps.
  - **d3-sankey** for daily Flows.
  - **elkjs** (or **d3-dag**) for deterministic layered Sugiyama DAG layout of Policies & Signals (far superior to force-directed layouts for causal depth and stale cascades).
- **App shell: TypeScript + Vite + Preact (compiled to a static bundle).** [app.js](file:///C:/Users/astro/Desktop/Eridu/viewer/app.js) already hits maintainability limits at 498 lines of manual `innerHTML` and `lastKey` diffing. TypeScript gives compile-time types generated directly from the JSON Schema contract, Vitest tests can run against the exact browser `data/` store on recorded bot runs, and a reactive timeline store keeps single/live/compare views synchronized with an LRU day-file cache (`day-1, day, day+1`).
- **Serving:** Static bundle in `viewer/dist/` works on any static host for public `observer/` folders; a tiny localhost-only Python script (`tools/serve_viewer.py`) adds proper HTTP `Range` polling for live runs and opt-in `--with-private-journal` mounting for local debugging.

#### 4. What would make the city view and the side-by-side replay worth sharing?

- **A distinctive *Eridu* architectural identity:** Warm limestone/parchment terrain, turquoise canals, mudbrick-to-courtyard-to-ziggurat buildings that visibly evolve across eras, crisp ink outlines, and warm-to-indigo day-phase lighting. It should look like an editorial architectural diorama, not a neon debug grid.
- **The "Coordination Circuit" overlay (making invisible swarm intelligence visible):** Show supply flows as soft material pulses, **automated policy firings** as crisp geometric gold/cyan circuit lines firing across districts, signal updates as subtle ripples, and shortages/errors as amber-red fractures. Viewers immediately *see* the difference between a swarm that wired up an automated economy (e.g., Sol's trace-based coordination prior from [lessons.md](file:///C:/Users/astro/Desktop/Eridu/docs/lessons.md#L21)) and a swarm burning turns on chat and manual logistics.
- **Story-first Side-by-Side Replay ("Same World, Two Swarms"):**
  - **Locked camera & identical seed geography** so spatial divergence pops instantly.
  - **Center Comparison Spine:** shared Day/Era/Phase clock, live wealth score + lead delta bar, side-by-side **Coordination Mix** bars (manual vs. policy vs. messages vs. signals vs. credit pooling), and analyzer-generated **Turning Point chapters** (*"Day 6: Family A deploys `grain_balance@v2`"*, *"Day 11: Family B hits grain shortage spiral"*) that jump both timelines straight to decisive moments.
  - Optional **District Delta Ghost Overlay** showing which districts are ahead/behind on the identical seed.
- **One-click shareability:** Permalinked deep URLs (`?compare=runA,runB&day=12&phase=action_policies&lens=circuit`) plus clean, deterministic 16:9 and 9:16 export presets with a compact title/score card, rule fingerprint, model pins, and optional 1-line auto-captions from analyzer milestones.

#### 5. Where does this design hide a failure, the way the v8.1 viewer did?

1. **Proof gap on non-message channels:** Draft 1 attaches journal delivery proofs only to *communication* events, leaving signals, versioned posts, and policy errors unproved. If a stale-signal warning or policy error is logged by the engine but silently omitted from a reader's prompt, the Policy & Signals graph would still draw `"reads signal"` and repeat the v8.1 blind spot. *Fix: require `channel_delivery_checked` proofs on every prompt-injected channel and render unproved edges dashed/red.*
2. **Absence-check blindness (leaks invisible):** Showing only "delivered" hides the inverse bug from [lessons.md](file:///C:/Users/astro/Desktop/Eridu/docs/lessons.md#L7-L9): cross-seat leakage (a DM, private memory, or observer artifact appearing in the wrong seat's prompt). *Fix: emit explicit `channel_leak_detected` records and surface absence-check counts as a first-class audit metric.*
3. **Conflating infrastructure failure with model inaction:** Draft 1 only shows committed day snapshots. A seat that failed an adapter attempt (below the stop-rule threshold), a retried wake, or a rolled-back uncommitted day looks like a passive/idle model unless adapter failures and aborted days are rendered explicitly as infrastructure states distinct from valid zero-action wakes.
4. **Prompt-ceiling truncation & deferral blindness (B10):** If constant-size prompt caps silently defer unread messages, clip subscriptions, or trigger omitted-history markers at N = 20/50, the model looks incompetent when the real bug is prompt starvation. *Fix: log per-wake byte/token headroom, omitted-history flags, and deferred counts in `wake_opened` and flag cap hits in Health & Agent Inspector.*
5. **Two-way instead of three-way accounting reconciliation:** Checking only `view totals == analyzer totals` passes even if the exporter mis-serialized or dropped an asset class from the engine journal. *Fix: check `engine journal == observer snapshot == analyzer aggregate == rendered view`, and treat unknown event types or schema mismatches as loud red banners + hard test failures (never silent fallbacks like [data.js](file:///C:/Users/astro/Desktop/Eridu/viewer/data.js#L106)).*
6. **Phase-blurring hides causal conflicts:** Smoothing a day's events into fake time slots (as [data.js](file:///C:/Users/astro/Desktop/Eridu/viewer/data.js#L8-L14) did) hides B3 causality—e.g., an explicit action draining stock before an action policy executes against live free assets, causing a policy refusal that still burns daily action allowance. *Fix: snap sub-day playback to real engine phases in `phase_order` and visibly render refused/conflict-lost actions.*
7. **Privacy leakage & silent model-identity drift:** Serving the raw run folder statically risks exposing `private/` prompts/interviews; omitting `identity_source` hides Codex-style requested-only model names ([lessons.md](file:///C:/Users/astro/Desktop/Eridu/docs/lessons.md#L15)). *Fix: physically isolate `observer/` from `private/` (tested by an absence test) and badge `model (effort) [identity_source]` in every header.*

---

### Ranked Changes to Draft 1

1. Extend byte-span delivery **and absence** proofs from messages to *all* prompt-injected channels (messages, posts, signals, policy errors, commissions) and surface them in every view.
2. Add a Stage 1 `Health & Audit` view + persistent Integrity Strip covering stop-rule proximity, adapter failures/retries, prompt-budget deferrals, `identity_source`, and 3-way reconciliation (`engine == snapshot == analyzer == view`).
3. Replace "static building positions per seed" with a seed terrain/district-hub layout plus deterministic unbounded-growth coordinates written into `building_placed` and snapshots (preserving B2's no-slot-limit rule).
4. Physically separate shareable `observer/` exports from `private/` journals (prompts, replies, interviews), enabling local Agent Inspector byte-span highlighting only via an explicit local-only mount.
5. Promote `Compare` (synchronized side-by-side replay on one seed) from a sub-item in Scores to a top-level mode with locked camera, center divergence spine, and Turning Point chapters, and separate single-run `Economy & Commissions` from experiment-level `Scaling`.
6. Lock sub-day scrubbing and animations to the manifest's `phase_table` and seeded `phase_order`, rendering refused actions, conflict losses, uncommitted days, and failed wakes explicitly instead of hiding them as idleness.
7. Replace 50-colour district coding in `City` with semantic zoom (LOD) and switchable City Lenses (*Specialty*, *Coordination Circuit*, *Stress/Health*, *Ownership*) plus a clickable Timeline Event Ribbon.
8. Replace force-directed graphs with a deterministic layered DAG layout (`elkjs`/`d3-dag`) for `Policies & Signals` (highlighting stale cascades and cap pressure) and a matrix/chord + threaded timeline for `Communication` at N = 50.
9. Build the static web app in TypeScript + Vite + Preact with JSON-Schema-generated contract types, LRU on-demand day loading, and Vitest contract tests on recorded bot runs; use PixiJS v8 for `City` and uPlot/d3-sankey/elkjs for analytical views.
10. Add `Commissions & Market` progress and daily `Action Allowance` usage (manual vs. policy vs. failed) to Stage 1–3 dashboards, and make Stage 1 `Compute` show attempt telemetry immediately before Stage 4 adds credit pooling.
11. Replace vague in-browser GIF export with deterministic frame-stepped WebM capture plus a headless Playwright export script for 16:9 / 9:16 shareable clips and deep-link URLs.
12. Amend Section E so visual browser checks cover `N = 3`, `N = 20`, **and `N = 50` (plus a side-by-side Compare pair)** and verify zero unknown-event fallbacks and zero private-data leakage into `observer/`.

---

### Proposed Event Schema (Data Contract)

**Common Envelope (every line in `observer/events/day-NNN.jsonl`):**
- `{ seq, day, phase, phase_order, type, seat?, provenance, data }`
  - `provenance`: `"engine" | "manual" | "policy:<id>@<ver>" | "market" | "system"`

**Run & Day Lifecycle:**
- `run_started`: `{ run_id, seed, rule_fingerprint, n_seats, max_days, switches, stop_rules, phase_table }`
- `day_started`: `{ day, era, apply_order }`
- `phase_started`: `{ phase }`
- `day_committed`: `{ day, wealth_total, wealth_delta, failed_seats, snapshot_sha256 }`
- `day_aborted`: `{ day, reason, failed_seats, threshold, rolled_back }`
- `run_ended`: `{ status, stop_reason?, final_day, final_wealth, final_delta, reconciliation_ok }`

**Wakes, Prompts, Attempts & Action Allowance:**
- `wake_opened`: `{ wake_id, seat, opening_snapshot_day, prompt_bytes, prompt_byte_cap, prompt_tokens_est, omitted_history, deferred_counts }`
- `attempt_recorded`: `{ wake_id, attempt_no, seat, requested_model, reported_model, identity_source, effort, tokens_in, tokens_out, tokens_reasoning, latency_ms, cost_usd, outcome, error_code? }`
- `wake_resolved`: `{ wake_id, seat, status, accepted_attempt?, actions_submitted, allowance_used, allowance_limit, summary? }`
- `action_refused`: `{ wake_id?, seat, action_kind, reason_code, conflict_winner?, allowance_charged, detail }`

**Buildings, Population & Housing:**
- `building_placed`: `{ building_id, type, level, owner, district_id, pos: [x, y], build_days, ref_value }`
- `building_state_changed`: `{ building_id, prev_state, state, level, workers_assigned, workers_needed, upkeep_met, ref_value, reason? }` (`constructing | active | idle | unstaffed | stranded | demolished`)
- `population_changed`: `{ district_id, seat, pop_before, pop_after, housing_cap, housing_tier_counts, cause }`

**Flows, Exchange & Shortages:**
- `resource_flow`: `{ from_entity, to_entity, from_seat?, to_seat?, item, qty, unit_ref_value, cause, commission_id? }` (`production | transfer | exchange | policy | consumption | upkeep | commission | market | salvage`)
- `shortage_recorded`: `{ entity_id, seat, district_id, item, demanded, supplied, shortfall, impact }`

**Commissions, Eras & Monuments:**
- `commission_opened`: `{ commission_id, era, items_required, reward_cash, deadline_day, partial_fill_allowed }`
- `commission_progressed`: `{ commission_id, contributor, item, qty, filled_total, target_total }`
- `commission_closed`: `{ commission_id, status, winners, tie_broken, payout_by_seat }` (`completed | expired | cancelled`)
- `era_changed`: `{ from_era, to_era, stranded_buildings, stranded_stock_value }`
- `monument_progressed`: `{ monument_id, stage, progress, target, contributor?, completed }`

**Communication & Universal Byte-Span Channel Proofs:**
- `message_queued`: `{ msg_id, from_seat, to_seats, thread_id?, text, overflow_action? }`
- `post_published`: `{ post_id, seat, version, title?, text, supersedes_version? }`
- `subscription_changed`: `{ seat, channel, target, action }` (`post | signal | policy_catalog`; `subscribe | unsubscribe | query`)
- `channel_delivery_checked`: `{ channel, ref_id, ref_version?, recipient, wake_id, status, prompt_sha256?, byte_start?, byte_end?, snippet_sha256?, reason? }` (`channel`: `message | post | signal | policy_error | commission`; `status`: `proved | deferred_overflow | rejected_cap | omitted_by_budget | undelivered_blocked | undelivered_missing`)
- `channel_leak_detected`: `{ channel, ref_id, unintended_seat, wake_id, byte_start, byte_end, prompt_sha256 }`

**Policies & Signals:**
- `policy_submitted`: `{ policy_id, version, kind, author, static_inputs, tier, status, reject_reason? }` (`signal | monitor | action_policy | chain`)
- `policy_adopted`: `{ seat, policy_id, version, action }` (`adopted | unadopted`)
- `signal_evaluated`: `{ signal_id, version, author, value_summary, stale, stale_reason?, inputs_read, steps_used, cap_hit? }`
- `policy_fired`: `{ seat, policy_id, version, trigger_signals, action_kind, outcome, allowance_charged, steps_used, outflow_value, cap_hit?, error_code? }`
- `policy_batch_refused`: `{ cycle_nodes, affected_policies, reason }`

**Compute Credits & Reconciliation:**
- `credit_changed`: `{ seat, delta, balance_after, cause, counterparty?, wake_id?, attempt_no? }` (`daily_grant | attempt_charge | transport_refund | transfer_in | transfer_out`)
- `accounting_checked`: `{ day, engine_wealth, snapshot_wealth, analyzer_wealth, delta, ok }`

---

CO-DESIGN: Unify verification and storytelling around a proof-backed, phase-true event contract with a toggleable "Coordination Circuit" overlay—rendering automated policy networks, signal cascades, and unproved/failed channels directly over synchronized side-by-side cities so silent bugs cannot hide and divergent swarm strategies are immediately visible.
