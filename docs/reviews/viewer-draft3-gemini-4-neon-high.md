Reviewed [viewer-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/viewer-design.md) (draft 3), [build-plan.md](file:///C:/Users/astro/Desktop/Eridu/docs/build-plan.md), and [viewer-draft2-gemini-4-neon-high.md](file:///C:/Users/astro/Desktop/Eridu/docs/reviews/viewer-draft2-gemini-4-neon-high.md).

### 1. Were all draft 2 changes adopted correctly?

**Yes—all 6 items from my draft 2 review were adopted faithfully, with none dropped or distorted:**
1. **Absence-check coverage & snippet hash:** `absence checks run` vs. `expected` per channel (shortfall = unproved red; deliberately skipped check test in G) and `snippet hash` on `channel_delivery_checked` are in B.3, C, D.5, E, and G.
2. **3-state pin status across every attempt:** `verified`, `unverified` (requested-only), and `mismatch or drift` audited per `attempt_recorded` are in C, D.1, E, and F.
3. **Aborted/retried day files, snapshots, and 4th reconciliation leg:** Committed (`events/day-NNN.jsonl`), aborted (`events/aborted/day-NNN-try-K.jsonl`), and provisional live (`events/live/day-NNN.jsonl`) files are separated; snapshots exist for committed days only; DOM readback checks the 4th leg in G.
4. **Research validity in Scaling, Compare, and Export:** Seed dispersion/intervals, `completed / attempted` counts, E1 per-N diagnostics, Compare compatibility guards, and title-card integrity/pin/identity stamps are all in C and F.
5. **Build-plan alignment:** `monuments` removed/marked conditional (C, E), token cap added to `wake_opened` (E), and an import-boundary test blocks engine/analyzer reads of `observer/layout/` (B.6, D.4, G).
6. **Section H staging:** `Communication` is in Stage 1; `Flows` and full `Economy/Commissions/Traders` are in Stage 2; Stage 4 adds credit accounting/Compute; schemas grow by stage (E); `observer/layout/` moves to Stage 6 with append-only daily files (D.4).

---

### 2. Is anything new wrong?

- **Stop-rule correction ([build-plan.md](file:///C:/Users/astro/Desktop/Eridu/docs/build-plan.md#L102-L104), C2):** The rule (`2 or more failed seats at every N`) cleanly resolves draft 2's contradiction. Two small loose ends:
  - The parenthetical says `"Draft 3 said..."` inside draft 3 itself, and `N = 9` vs. `10` is no longer a threshold boundary—the small-N boundary to test is **`N = 3`** (1 failure commits, 2 aborts) alongside `N = 20`.
  - It does not state whether a failure on an **aborted (rolled-back)** day counts toward a seat's 3-day consecutive-failure stop streak, or what caps retries per day before the run halts.

- **three.js change ([viewer-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/viewer-design.md#L37), [F](file:///C:/Users/astro/Desktop/Eridu/docs/viewer-design.md#L95-L113), [G](file:///C:/Users/astro/Desktop/Eridu/docs/viewer-design.md#L123-L126)):** The kit and orthographic style are solid, but four WebGL/export details need tightening:
  - **Camera wording:** `"fixed orthographic camera"` can be read as no pan/zoom, which conflicts with Semantic Zoom (C) and Compare's locked camera. State **fixed-angle orthographic camera (pan and zoom only; no free 3D orbit)**.
  - **Compare & capture architecture:** Mounting two separate `WebGLRenderer` instances at `N = 50` duplicates GPU resources and risks frame drift; plain canvas WebM capture also omits DOM overlays (title card, integrity strip, divergence spine). Use one shared scissored `WebGLRenderer` (or explicit synchronized compositing) for Compare and capture.
  - **Headless Playwright & determinism:** Deterministic WebM capture and headless browser checks with three.js require a **deterministic frame-stepped animation clock** (not wall-clock `requestAnimationFrame`) and explicit headless WebGL support + a **non-blank canvas check** (so silent WebGL init failures don't pass as black screenshots).
  - **Offline assets:** Require KayKit models/atlas to be **vendored locally** (no CDN fetches) so the static bundle and offline tests work reliably.

- **E3 engineering ([build-plan.md](file:///C:/Users/astro/Desktop/Eridu/docs/build-plan.md#L17-L27), [B5](file:///C:/Users/astro/Desktop/Eridu/docs/build-plan.md#L52-L57); [viewer-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/viewer-design.md#L33-L84), [H](file:///C:/Users/astro/Desktop/Eridu/docs/viewer-design.md#L135)):**
  - **Missing channel audit & early-leak check:** B5 says trader visit announcements are proved `"like any other channel"`, yet Health and Audit (C) and Stage 2 (H) omit trader announcements from the audited channel list. For a timed broadcast channel, absence checks must also prove visits are **absent before `announce_day` and when waves are off**, or an early-leak bug breaks advance notice silently.
  - **Failed wake on announcement day & missing snapshot state:** Because a day commits when 1 seat fails (C2), a one-shot announcement on `announce_day` would leave a failed seat blind; upcoming announced visits should persist in the compact prompt state across `announce_day..end_day`. Likewise, `snapshots/day-NNN.json` (D.3) omits announced/active visits and remaining wave quotas/fills (and `daily_summary.json` omits announced visits), breaking on-demand day jumps (D.6) without browser engine logic (B.2).
  - **Waves-off ablation confound:** E3 says `"With waves off, demand is constant. That gives the same-N ablation for adaptation."` If waves-off simply omits above-reference trader buying/commissions instead of matching time-averaged demand/surplus, `waves ON − waves OFF` conflates **higher available profit** with **adaptation**.
  - **Quota & settlement edge cases:** B5 handles overlapping visits for the same good, but does not state whether wave quantities are per-visit or per-day caps, how competing same-day sales partial-fill/tie-break when a wave quota runs out, or that traders are **buy-only** (preventing buy-low/sell-high arbitrage against reference prices). Also clarify `"commissions accepted during a wave"` (B5) against B6/E, which have no `commission_accepted` event.
  - **`rule_fingerprint` scope:** E3 says the per-seed preset wave schedule is `"part of the rule fingerprint"`. Hashing the *per-seed* schedule makes `rule_fingerprint` vary across seeds in a Scaling run; hash the **wave rule table / generator spec** (and lead time) into `rule_fingerprint` and record the seed's realized schedule in `run_manifest.json`.

---

FINAL: AGREE WITH CHANGES
- Add trader announcements (Stage 2) to Health and Audit with delivery proofs plus pre-announcement/waves-off absence checks, keep announced visits in the prompt state snapshot across `announce_day..end_day` (covering 1-seat failed wakes), and include announced/active visits and remaining wave quotas in `snapshots/day-NNN.json` (and announced visits in `daily_summary.json`).
- Tighten E3 in [build-plan.md](file:///C:/Users/astro/Desktop/Eridu/docs/build-plan.md): define the waves-off constant-demand baseline to isolate adaptation rather than surplus size, specify wave quota cap/partial-fill/tie-break rules and buy-only traders (plus align B5's `"accepted"` commission wording with B6/E), and hash the wave rule table/generator—not the per-seed instance—into `rule_fingerprint`.
- Tighten the three.js spec in [viewer-design.md](file:///C:/Users/astro/Desktop/Eridu/docs/viewer-design.md): clarify fixed-angle orthographic pan/zoom, vendor KayKit assets locally, share one `WebGLRenderer` (or synchronized HUD composite) for Compare and capture, and require a deterministic frame-stepped clock plus headless WebGL non-blank canvas checks in Playwright.
- Clean up C2's stop-rule note (`"Draft 3 said"` typo, include `N = 3` in boundary tests) and state whether aborted-day failures advance a seat's 3-day streak and what caps per-day retries.
