Reviewed [REVIEW_BRIEF.md](file:///C:/Users/astro/Desktop/Eridu/REVIEW_BRIEF.md), [viewer-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/viewer-design.md), [build-plan.md](file:///C:/Users/astro/Desktop/Eridu/docs/build-plan.md), and [viewer-neon-codesign.md](file:///C:/Users/astro/Desktop/Eridu/docs/reviews/viewer-neon-codesign.md).

### 1. What is wrong, unsafe for the research, or likely to hide a failure?

1. **Absence-check coverage is unproved (`leaks == 0` hides a skipped check).** Section C requires "absence checks for everyone else" on every channel, but `delivery_audit.json` (D.5) and Section E only log `channel_leak_detected` (negative events) and intended-recipient `channel_delivery_checked`. If the absence scanner breaks or skips a channel (e.g., posts or policy errors), `leaks == 0` looks green—the same silent-verification trap as v8.1. Track `absence_checks_run` vs. `absence_checks_expected` per channel and treat any shortfall as unproved (red).
2. **Mid-run identity drift and unverifiable pins can be masked.** `run_manifest.json` (D.1) stores one `reported_model`, `identity_source`, and boolean `pin_verified` per seat. That conflates provider-verified pins with echoed `requested_only` adapters and can mask mid-run model drift on later attempts (`build-plan.md` C3.5). Audit every `attempt_recorded` event and use a 3-state status (`verified`, `unverified_requested_only`, `mismatch_or_drift`).
3. **Aborted/rolled-back days are underspecified in files and reconciliation.** D.2 writes committed and aborted days into `observer/events/day-NNN.jsonl` and D.3 writes snapshots from `day-000` through the end, without defining: (a) how a rolled-back day that is retried avoids overwriting or colliding in `day-NNN.jsonl` (hiding the abort), or (b) what `snapshots/day-NNN.json` and `accounting_checked` contain for an aborted day. Also, `accounting_checked` only reconciles 3 legs (engine, snapshot, analyzer); specify how the 4th leg (`rendered view`) is checked in runtime/tests.
4. **Research-validity gaps in `Scaling`, `Compare`, and `Export`.**
   - `Scaling` omits seed dispersion/CIs, per-cell `completed / attempted` run counts (hiding survivorship bias when hard seeds abort under C3.5), and the E1-required per-N resource-access and commission-difficulty diagnostics.
   - `Compare` and `Export` (Section F) do not require compatibility guards (same `seed`, `rule_fingerprint`, `N`, `switches`) or stamp the Integrity Strip status and `identity_source` onto exported clips, risking shareable replays of mismatched or failed runs.
5. **Contract mismatches with [build-plan.md](file:///C:/Users/astro/Desktop/Eridu/docs/build-plan.md).**
   - **`monuments` / `monument_progressed`** appear in Sections C, D.3, and E, but do not exist anywhere in [build-plan.md](file:///C:/Users/astro/Desktop/Eridu/docs/build-plan.md). Remove them or mark them deferred/optional.
   - **`wake_opened`** logs byte cap and estimated tokens, omitting `prompt_token_cap` (`build-plan.md` B10 requires ceilings in both bytes and tokens).
   - **`observer/layout/` (E2)** does not specify its file layout or incremental update behavior for live polling (`tools/serve_viewer.py`), and lacks an automated import-boundary test proving the engine and analyzer never read it.

### 2. Is the Section H amendment sound against the rest of the build plan?

**Mostly sound in intent, but needs four fixes to align with [build-plan.md](file:///C:/Users/astro/Desktop/Eridu/docs/build-plan.md) C3:**

- **Sound:** Bringing the data contract, `observer/` vs. `private/` split, and `Health and Audit` (with integrity strip) into Stage 1 catches channel/accounting bugs immediately; `Scaling` in Stage 2 directly supports E1 flatness calibration; `Policies and Signals` in Stage 3 matches C3.3.
- **Fixes needed:**
  1. **`Communication` fell out of Section H completely** (absent from Stages 1, 2, 3, and 6), even though messages and versioned posts ship in Stage 1 (`C3.1`) and caused the v8.1 bug. Put `Communication` in Stage 1.
  2. **Stage 4 is missing from Section H**, even though Section C specifies Stage 4 unlocks credit transfers, pooling, and transport refunds in `Compute` (`C3.4`).
  3. **Do not freeze Stage 2–4 schemas in Stage 1.** Stage 1 + Section G currently imply schemas and contract tests for *every* event type in Stage 1—before eras/market (Stage 2), the C5 Starlark/interpreter policy spike (Stage 3), or compute credits (Stage 4) exist. Lock the envelope, manifest, `observer/`/`private/` split, and Stage-1 schemas in Stage 1, and add Stage 2–4 schemas/tests incrementally (keeping strict unknown-event rejection on from Stage 1).
  4. **Rebalance Stage 1 UI scope.** Building `Flows` (d3-sankey) and a full `Economy and Commissions` UI in Stage 1 targets a 1-commission stub economy and will churn in Stages 2–3. Keep Stage 1 focused on `Health and Audit`, `Communication`, `Agent Inspector`, `Compute` telemetry, and a minimal `Economy` table; move `Flows` (and full Economy/Commissions/Market) to Stage 2, and defer `observer/layout/` generation to Stage 6 (City).

### 3. Neon only: did the merge keep your input faithfully?

**Yes—the merge is very faithful.** It preserved the core architecture and almost all 12 ranked proposals from [viewer-neon-codesign.md](file:///C:/Users/astro/Desktop/Eridu/docs/reviews/viewer-neon-codesign.md): universal channel proofs with dashed-red unproved edges, Stage 1 `Health and Audit` + integrity strip (cleanly sharpened to 4-way reconciliation), physical `observer/` vs. `private/` isolation with absence test and `--with-private-journal`, top-level `Compare` mode with divergence spine and Turning Point chapters, `Scaling` split from `Economy and Commissions`, semantic zoom + 4 City lenses + Timeline Event Ribbon, `elkjs` layered DAG + matrix/chord Communication, TS/Vite/Preact/PixiJS v8/uPlot/d3-sankey + schema-generated types + Vitest, phase-true playback with explicit failure states, WebM + Playwright export, and N = 3/20/50 + Compare browser checks. Moving positions out of engine snapshots into cosmetic `observer/layout/` files cleanly satisfies E2 while keeping unbounded growth (B2).

**Dropped or trimmed items worth noting:**
- `Communication` and Stage 4's `Compute` credit-pooling unlock were kept in Section C but **dropped from Section H**.
- **Positive absence-check counts** (`absence_checks_run` vs. `expected`) and `snippet_sha256` on `channel_delivery_checked` were dropped from D.5 and E.
- **Outside Market** visibility in `Economy and Commissions` (`Commissions & Market` in my draft) was reduced to a flow cause only.
- Minor acceptable omissions: `prompt_token_cap` in `wake_opened`, optional District Delta Ghost Overlay and auto-captions in `Compare`/export, and explicit static-mode `"Private journal not attached"` fallback text.

FINAL: AGREE WITH CHANGES
- Add `absence_checks_run` vs. `absence_checks_expected` per channel to `delivery_audit.json` and Health & Audit (flagging any shortfall as unproved red) and include `snippet_sha256` in `channel_delivery_checked`.
- Replace boolean `pin_verified` with a 3-state pin status (`verified`, `unverified_requested_only`, `mismatch_or_drift`) audited across every `attempt_recorded` event to catch mid-run identity drift.
- Specify unambiguous file, snapshot, and reconciliation semantics for aborted/retried days (preventing `day-NNN.jsonl` overwrites) and document how the 4th reconciliation leg (`rendered view`) is verified.
- Add seed dispersion, `completed / attempted` run counts, and E1 per-N resource/commission difficulty diagnostics to `Scaling`, and stamp compatibility + Integrity Strip + `identity_source` badges on `Compare` and exported clips.
- Remove `monuments` / `monument_progressed` (absent from `build-plan.md`) or mark them optional/deferred, add `prompt_token_cap` to `wake_opened`, and add a boundary test proving engine/analyzer code never imports `observer/layout/`.
- Fix Section H to add `Communication` to Stage 1, add Stage 4's `Compute` credit/pooling views, stage event schemas across Stages 1–4 instead of freezing post-spike schemas in Stage 1, move `Flows` (and Market details) to Stage 2, and defer `observer/layout/` generation (with a live-safe file layout) to Stage 6.
