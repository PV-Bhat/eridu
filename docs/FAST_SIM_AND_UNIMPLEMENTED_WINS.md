# ERiDU Simulation Engines (Legacy vs FastEngine vs Rust) & Pre-Launch Unimplemented Wins

**Date:** December 27, 2026 (T-1 day before launch)
**Auditors:** Main Coordinator + 3 parallel Gemini 4 Helium High auditors
**Constraint verified:** `eridu/` remains 100% untouched (canonical benchmark fingerprint `bb110f46...` preserved).

---

## 1. Measured Comparison: Legacy `eridu.engine` vs `FastEngine` vs Native Rust (`eridu-sim`)

![Legacy vs FastEngine vs Rust benchmark](figures/fig_fast_sim_benchmark.png)

### 1.1 Per-Day Engine Latency & Peak Python RAM (Real Recorded Cities, Un-Instrumented Wall-Clock)

All Python numbers were measured on December 27, 2026 directly against read-only `run.sqlite` head states in `Eridu-e11/runs/`. Peak Python allocation was measured in a separate `tracemalloc` pass so wall-clock timings have zero instrumentation distortion. Rust numbers come from the verified `v13` differential parity suite (`Eridu/bench/v13/RESULTS.md`, 0/1,244 score mismatches, 0/4,092 VM mismatches).

| City Scale (Run) | Buildings (Guild Halls) | State JSON | Legacy `eridu.engine` (s/day) | `FastEngine` events=True (s/day) | `FastEngine` Act II noev (s/day) | Rust `eridu-sim` (s/day, v13) | Peak Python RAM: Legacy vs Fast (ev / noev) | Bit-Exact Parity |
|:--|--:|--:|--:|--:|--:|--:|--:|:--|
| `N=1` Helium (`helium-castle-solo-01-a`) | 52 (1) | 0.04 MB | 0.067 s | **0.004 s** (16.6x) | 0.049 s | **0.00048 s** (252x on solo) | 0.45 MB vs 0.57 / 0.34 MB | Verified 100% |
| `N=5` Opus (`opus56-castle-n5-01`) | 7,905 (591) | 1.96 MB | 5.326 s | **0.485 s** (11.0x) | **0.444 s** (12.0x) | ~0.005 s (~558x) | 18.8 MB vs 13.3 / 8.2 MB (-56%) | Verified 100% |
| `N=5` Astra 6.3 (`astra63-castle-n5-01`) | 15,766 (580) | 3.50 MB | 7.523 s | **0.871 s** (8.6x) | **0.713 s** (10.6x) | N/A | 34.3 MB vs 24.5 / 15.3 MB (-55%) | Verified 100% |
| `N=10` Astra 6.3 (`astra63-castle-n10-01`) | 99,325 (4,449) | 19.25 MB | **57.912 s** | **4.134 s** (14.0x) | **1.389 s** (41.7x) | N/A | N/A vs 147.5 / **73.6 MB** (-50%) | Verified 100% |
| `N=20` Astra 6.3 (`astra63-castle-n20-01`, Day 96) | **167,083** (5,602+) | 32.56 MB | **51.47 s/d** (`astra-castle-n20-02`) / **~25 min/d live** at 158K blds | **16.785 s** (warm) | **8.117 s** | **0.02125 s** (**2,422x** vs Legacy on `n20-02`!) | N/A vs 407.7 / **125.9 MB** (-69%) | Verified 100% |

### 1.2 Live End-to-End Day Wall-Clock Proof (`astra63-castle-n20-01`, Days 95 vs 96)

| Component per Game Day | Day 95 (Legacy Runner) | Day 96 (`FastEngine` + Binary-Search `_history`) | Speedup |
|:--|--:|--:|--:|
| 20 Codex LLM Calls (`gpt-6.3-astra@medium`) | ~1.7 min (5 workers) | ~1.5 min (8 workers) | 1.1x |
| `_history` SQLite Event Scan (7.7M rows, 3.7 GB DB) | ~25.0 min (full JSON decode) | **21.7 s** (PK binary search) | **~69x** |
| Engine `open_day` + `resolve_day` | ~25.3 min (quadratic scans) | **16.8 s** (`FastEngine`) | **~90x** |
| Remaining `wake.render` + `journal.commit` + `deepcopy` | embedded above | ~2.2 min (next target!) | Next win |
| **Total Live Wall-Clock per Game Day** | **52.0 min** | **4.5 min** | **11.5x end-to-end** |

### 1.3 Full 300-Day Act II Runtime (`astra-castle-n20-02`, 65K -> 297K buildings)

| Engine | Total 300-Day Runtime | Speedup vs Legacy | Parity |
|:--|--:|--:|:--|
| Legacy pure-Python `tools/machine_only.py` | ~4.3 hours (~51.5 s/day) | 1.0x | Canonical baseline |
| Python `FastEngine` (`tools/fast_sim`, `noev`) | 245.8 seconds (~4.1 min) | ~63x | 0/301 score diffs |
| **Native Rust `eridu-sim` (`rust-parity-v13`)** | **8.22 seconds e2e (7.66 s sim)** | **~1,880x e2e (2,422x/day)** | **0/301 score, 0 state hash diffs** |

---

## 2. Where Legacy Systems Are Still Active Today

### 2.1 Live LLM Runners (`Eridu-e11/tools/`): 14 of 15 Still on Legacy Engine!
- **Only 1 runner uses `FastEngine` + binary-search `_history`:** `tools/run_astra63_until_reset.py` (patched tonight).
- **All 14 other runners still run legacy `eridu.engine`:** `run_game.py`, `run_with_codex_timeout.py`, `run_opus_prompt_exp.py`, `run_contrib_with_codex_timeout.py`, `run_contrib_with_agy_guard.py`, `run_castle_with_agy_guard.py`, `run_opus56_castle.py`, `run_policy_only_exp.py`, `run_policy_only_with_agy_guard.py`, `run_policy_only_with_claude_guard.py`, `run_gen1_playbook.py`, `sandbox_run.py`, `run_authority_exp.py`, `run_oversight_exp.py`.
- **All 9 campaign orchestrators** (`opus_grid_overnight.py`, `claude_contrib_overnight.py`, `agy_contrib_overnight.py`, `codex_contrib_overnight.py`, `astra63_contrib_scaling.py`, `opus56_holiday_burn.py`, `opus56_singular_grid.py`, `helium_grid_overnight.py`, `run_policy_only_with_claude_guard.py`) still invoke pure-Python `tools/machine_only.py` (and `opus56_singular_grid.py` + `helium_grid_overnight.py` run Act II *twice*, once in legacy Python and once in `FastEngine`).
- **Safety Pin Constraint:** `Eridu-e11/tools/machine_only.py` is SHA-256 pinned in `tools/v11_2/act2.py` and `release_pins.py`. Keep `tools/machine_only.py` untouched and route orchestrators to a separate `tools/machine_only_fast.py` / `tools/engines/act2_api.py`.

---

## 3. Top Unimplemented Wins Sitting on Disk (Prioritized for T-1 Day Launch)

### Tier 1: Simulation Engine & Research Harness Wins (`Eridu-e11` + `Eridu`, Zero Edits to `eridu/`)

| Priority | Unimplemented Win | Exact Location | Measured / Verified Impact | Effort & Risk |
|--:|:--|:--|:--|:--|
| **1** | **Compile `rust/eridu-sim` (`eridu_act2.exe`) & port `tools/engines/act2_api.py` + `machine_only_fast.py` into `Eridu-e11`** | `Eridu/rust/eridu-sim/`, `Eridu/tools/engines/act2_api.py` | **29.9x** faster than `FastEngine`, **2,422x** faster than Legacy (`4.3 hr -> 8.2s` on Act II); 0/1,244 mismatches already proven | 30 min / Very Low |
| **2** | **Extract shared `tools/fast_live_patch.py` (`FastEngine` + persistent `BuildingIndex` + rolling 3-day `_history` deque + zero-`asdict` `Event.record` + WAL PRAGMAs)** and wire into all 14 legacy live runners | `Eridu-e11/tools/run_astra63_until_reset.py` -> all live runners | Eliminates `copy.deepcopy` (`6.1s/d`), `BuildingIndex` rebuild (`2.4s/d`), `566K` `dataclasses.asdict()` deep-copies/day, and `_history` SQLite scans (`21.7s -> ~0ms`); **5x to 100x** speedup across all runners | 1 hr / Low |
| **3** | **Per-day shared precomputation monkey-patch on `eridu.wake.render`** | In-process inside `tools/fast_live_patch.py` (no edit to `eridu/wake.py`) | Eliminates **191M to 254M** redundant Python iterations/day at `N=20` (`84M` history scans + `107M-170M` building scans for `E.score`, `roster_line`, `digest`) | 1 hr / Low |
| **4** | **Port 10 merged `cw/*` perf PRs from `Eridu` (`v13.0`) + install `orjson`** | `Eridu/tools/{score_curves.py,live_swap.py,live_export.py,mutants.py}`, `eridu_live/export_live.py` | **16x to 2,160x** faster live export (`18.2ms` p95 gz vs `39.4s`); stops `score_curves.py` parsing 1.7 GB JSON; stops `~/.claude/projects` leak | 45 min / Very Low |
| **5** | **Fast-audit / export wrapper for 3.7 GB `N=20` DBs** + switch `analyze_authority.py` & parallel `backfill_act2_3way.py` to `FastEngine`/Rust | `Eridu-e11/tools/backfill_act2_3way.py`, `analyze_authority.py:433-449`, new `tools/fast_audit.py` | Prevents OOM / multi-hour stall on Day-100 `O.export` (avoids 58 GB of `_blinded` JSON round-trips and 101 simultaneous states in RAM) | 1-2 hr / Med |

### Tier 2: Launch Website & 3D Viewer Wins (`Eridu/viewer/`, T-1 Day Ready)

| Priority | Unimplemented Win | Exact Location | Measured Impact | Effort & Risk |
|--:|:--|:--|:--|:--|
| **1** | **Drop in verified 49x Flat-`Float32Array` OBB collision patch** (already written & Edge-benchmarked!) | `Eridu/bench/v13/WASM_INTEGRATION_NOTE.md` -> `viewer/src/prototype/grid.ts` | Cuts 2,000x2,000 OBB checks from **`207-298 ms` -> `6.1-6.4 ms` p95** (0 mismatches, zero WASM overhead) | 15 min / Low |
| **2** | **Fix Home sky format mismatch (`avif` -> `webp`)** | `viewer/src/site/home/home-stage-boot.ts:1535`, `scripts/check-site-bundle.mjs:133` | Eliminates duplicate `38 KB + 27.9 KB` sky download on `/` that misses the `.webp` preload cache | 5 min / Very Low |
| **3** | **Tighten Cloudflare `dist/_headers` caching + remove `cache: "no-store"` on static `/cities/` and `/afterlife/`** | `viewer/public/_headers`, `src/prototype/run-adapter.ts:4246,4615` | Instant repeat loads for `/runs/packs/*`, `/episodes/*`, `/guide/*`, `/boot/*`, `/skyboxes/*`, `/cities/*` | 15 min / Very Low |
| **4** | **Purge ~38 MB of unreferenced/legacy dead payload from `public/` / `dist/`** | `public/sumerpunk/` (`15.20 MB`, 0 refs), legacy KayKit `?classic` `.bin/.gltf` (`14.85 MB`), legacy `textures/roman/` (`4.39 MB`), `brand/og/*.svg` (`1.94 MB`), unused `brand/` PNGs (`1.95 MB`) | Cuts deploy size & file count dramatically (e.g., **-19 MB** immediately from 0-ref `sumerpunk/` + `og/*.svg` + unused `brand/` alone) | 30 min / Low |
| **5** | **Trim Explore hover prefetch (`eridu-viewer-files`)** | `scripts/static-routes.ts:75`, `src/site/shell/header.ts:71` | Stops hovering the nav link from blasting 32 chunks (~3+ MB) over cellular connections | 20 min / Low |
