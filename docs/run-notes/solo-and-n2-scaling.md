# Rigorous N=1 (Solo) and N=2 Scaling Study — Living Experimental Log (2026-12-02)

**Owner approval (2026-12-02 17:53 local):** Extend scaling curves back to `N = 1` and `N = 2` across
`gpt-6.2-sol`, `gpt-6.2-astra`, `gemini-4-hydrogen`, `gemini-4-neon`, and `claude-opus-5-5` (conserving
Claude limits — **no Fable runs** until the weekend before Tuesday's reset), and construct a statistically
rigorous **isolated solo extrapolation baseline** (`k × (N=1)` vs shared `N = k` swarm) alongside the full
`N ∈ {1, 2, 3, 5, 10, 20}` curves.

## 1. Experimental Protocol & Rigor Upgrades

- **Engine & Fingerprint:** ERiDU `v11.1` `castle` preset (`rules_sha256 = bb110f463f66447857236ac42ef022c338d9f9e2c3707eb925056cec35990350`),
  100 days (Act I) + deterministic `tools/machine_only.py --to 400` (Act II, 0 LLM calls), effort `medium`, headless via `tools/hidden_launch.py`.
- **Matched-World Design (per model):**
  - `N = 2`: 2 cities (`seed = 1`, `seed = 2`) — matches the exact seed 1 & seed 2 world/trader schedules of `N ∈ {3, 5, 10, 20}`.
  - `N = 1` (Solo): 10 independent cities (`5` replicates on `seed = 1`: `*-solo-01-a..e`; `5` replicates on `seed = 2`: `*-solo-02-a..e`) — matches `opus-solo-01/02-a..e` 1:1, enabling BOTH exact paired `5 × (N=1)` vs `1 × (N=5)` comparisons on identical trader schedules AND non-parametric bootstrap extrapolation (`B = 10,000`) with 95% CIs for `k ∈ {2, 3, 5, 10, 20}`.
- **Mechanical Control Baseline:** Deterministic `StewardCastle` bot sweep across `N ∈ {1, 2, 3, 5, 10, 20}` (seeds `1..5`) explicitly quantifies the `ceil(N / 3)` castle-order structural factor and monument contributor cap (`min(2, N)` / `min(3, N)`).
- **N=1/N=2 Zero-Silent-Failure Gate (`solo_n2_rigorous_grid.py`):** Because `FAILED_SEATS_ABORT = 2` can let a single transport failure commit an empty day on `N = 1` (or 1 seat on `N = 2`), every finished journal is audited via `eridu.audit.audit()` AND row-verified in SQLite `attempts` for `committed_unaccepted_final == 0`, `pin_status == "verified"`, and `days == 100`.
- **Quota Safety Reserves (measured at 2026-12-02 17:56 local):**
  - **Codex:** `99.0%` weekly remaining (resets `2026-12-09 14:20 UTC`). Lane stops cleanly at `< 25%` weekly reserve.
  - **Gemini (`agy`):** `93.0%` weekly / `98.8%` 5-hour remaining. Lane pauses at `< 25%` 5h (resumes `>= 45%`) and stops at `< 30%` weekly reserve.
  - **Claude:** Strictly `opus-castle-n2-01` & `opus-castle-n2-02` only (`4` agent-games ≈ `~0.2%` weekly; zero Fable runs) plus zero-cost `machine_only` D400 backfill on the 10 existing `opus-solo-*` runs.

## 2. Run Queue & Provenance

Structured provenance is appended per completed game to `runs/solo_n2_ledger.jsonl`.
Launcher: `docs/run-notes/launchers/solo_n2_rigorous_grid.py`.

| Lane | Model | Queue | Agent-Games | Status |
|---|---|---|---:|---|
| `claude` | `claude-opus-5-5@medium` | Backfill D400 on `opus-solo-01/02-a..e` (0 API) + `opus-castle-n2-01..02` | 4 | **COMPLETE (`100%` CLEAN, verified pins; 0 Fable used)** |
| `codex` | `gpt-6.2-sol@medium`, `gpt-6.2-astra@medium` | `sol-castle-n2-01..02`, `sol-solo-01/02-a..e`, `astra-castle-n2-01..02`, `astra-solo-01/02-a..e` | 28 | **COMPLETE (`0` failed wakes; `50%` weekly quota remaining)** |
| `gemini` | `gemini-4-hydrogen@medium`, `gemini-4-neon@medium` | `hydrogen-castle-n2-01..02`, `hydrogen-solo-01/02-a..e`, `neon-castle-n2-01..02`, `neon-solo-01/02-a..e` (+ `01-f` clean replacement for Day-6 abort `01-d`) | 28 | **COMPLETE (`100%` CLEAN, verified pins; `85%` weekly quota remaining)** |

## 3. Final Results Summary (`60/60` Grid Runs Complete — `148` Total 100-Day Castle Runs + `110` Bot Controls)

### Complete 5-Model Table (Fingerprint `bb110f463f66`, `0` Committed Failed Wakes)

| Model | `N = 1` Mean (`n = 10`) | `N = 1` Median | `N = 1 → 2` Wakes/Ag | `N = 1 → 2` Eff. Drop | Control-Adjusted Synergy (`N = 2 / 3 / 5 / 10 / 20`) | Paired `5 × Solo` vs. `Shared(N = 5)` (Seed 1 / Seed 2) |
|---|---:|---:|---:|---:|---|---|
| `gpt-6.2-astra` | `2,643,558` | `2,753,059` | `44.8 → 79.8` | `42.5×` | **`0.06× / 0.08× / 0.05× / 0.06× / 0.24×`** | **`0.059×` / `0.031×`** |
| `gpt-6.2-sol` | `79,472` | `53,498` | `16.4 → 41.2` | `2.2×` | **`0.68× / 0.64× / 0.84× / 0.92× / 0.79×`** | **`0.733×` / `0.722×`** |
| `gemini-4-neon` | `100,002` | `83,411` | `25.7 → 69.5` | `5.3×` | **`0.47× / 0.32× / 0.38× / 0.38× / 0.32×`** | **`0.345×` / `0.292×`** |
| `gemini-4-hydrogen` | `19,451` | `19,971` | `21.8 → 56.8` | `4.7×` | **`0.56× / 0.61× / 0.86× / 0.81× / 0.85×`** | **`0.980×` / `0.331×`** |
| `claude-opus-5-5` | `13,967` | `13,338` | `28.4 → 35.2` | `5.2×` | **`0.18× / 0.20× / 0.11× / 0.10× / 0.07×`** | **`0.148×` / `0.076×`** |

> **Provenance notes:**
> 1. **Codex `unverified_pins`:** Codex CLI (`codex exec --json`) omits server-resolved model IDs (`model_source="requested"`), so `solo_n2_rigorous_grid.py`'s strict pin gate flags Codex rows `clean: false` in `runs/solo_n2_ledger.jsonl` even when `eridu.audit` passes, `days == 100`, `committed_transport_failures == 0`, and `committed_unaccepted_final == 0`. All `24/24` completed Sol and Astra runs passed full audit with zero failed wakes.
> 2. **Neon `01-d` replacement:** `neon-solo-01-d` aborted cleanly at Day 6 (`rc = 1`) after a transient `agy` empty-reply streak and is preserved untouched in provenance; `neon-solo-01-f` (`29,629`, `15` wakes, `100% CLEAN`) replaced it to complete the balanced `5` seed-1 + `5` seed-2 solo set.
> 3. **Deferred mega-city Act II continuations:** Six exponential `Astra` runs (`astra-castle-n2-01` plus `astra-solo-01-b/c/e`, `02-a/b/c/d` exceeding `180s` pure-Python simulation to Day 400 due to `2k–40k+` buildings at Day 100) have complete Day-100 journals and observer exports, with offline `machine_only.py` deferred so the LLM sweep stayed unblocked.
> 4. **Key scientific takeaway:** Across `25 / 25` `(model, N)` cells and `10 / 10` paired world-matched `5 × Solo` vs. `Shared(N = 5)` tests, **no frontier model beats equal-agent solo parity (`1.00×`)**. The worst relative synergy occurs at opposite ends of capability (`Opus` via Day-1 withdrawal; `Astra` via peer disruption of solo exponential compounding, where `6/10` solos topped `2.2M`, peaking at `5.85M` in `27` wakes despite identical Castle/Monument unlock timing across `N = 1..20`).
