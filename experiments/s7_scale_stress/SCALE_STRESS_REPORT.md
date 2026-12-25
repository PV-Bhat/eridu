# Open Eridu E12 Mega-City Scale Stress Report (N = 20, 50, 100, 140)

> **Schema:** `s7-scale-stress-1.0` | **Base Seed:** `7000` | **Horizon:** `100` days (`18` fast-start keyframes) | **Benchmark Wall Time:** `113236.2 ms`
> **Engine Integrity:** Zero edits under `eridu/` or `docs/eridu-v11-corpus.json`; zero `.epack` files written to `viewer/public/`.

---

## 1. Executive Summary & Calibration Anchor

This report stress-tests Open Eridu simulation telemetry generation, `.epack` gzip payload scaling,
browser decode memory, WebGL `InstancedMesh` buffer headroom, and camera LOD/culling budgets across
`N = 20, 50, 100, 140` agents (up to the viewer's hard `MAX_AGENTS = 140` ceiling in `architecture.ts:114`).

### N=20 Calibration Against Archived `astra-castle-n20-02` (`ep1-faststart.epack`)

| Metric | Empirical (`astra-castle-n20-02`) | Synthetic N=20 | Alignment |
| :--- | :---: | :---: | :---: |
| Day-100 Buildings | `65,075` | `65,075` | `+0.00%` |
| Day-100 Active Policies | `511` | `511` | Exact regime match |
| 18-Frame Raw JSON | `23,905,482 B` | `15,486,754 B` | Calibrated `PackedRunBundleV1` |
| 18-Frame Gzip Payload | `2,305,426 B` | `1,833,077 B` | Same compression class |
| 18-Frame Gzip Ratio | `10.37x` | `8.45x` | Policy-AST dominated |

---

## 2. Coastal Expansion Geometry (`R(N, rho) = 140 + 50*sqrt(N) + max(0, rho - 38)`)

Exact match to `viewer/src/prototype/world-plan.ts` and `s7-scale-budget.test.ts`:

| Cohort `N` | `R(N, 38)` | `R(N, rho_d100)` | `seafrontZ` | `eastCoastX` | `MAX_DIST (3.4*R)` | Piers | Est. Voronoi Blocks |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`N = 20`** | `363.61` (`364`) | `363.61` (`rho=38.0`) | `152.7` | `532.7` | `1320.0` | `4` | `304` / `2,240` |
| **`N = 50`** | `493.55` (`494`) | `505.25` (`rho=49.7`) | `207.3` | `701.6` | `1678.1` | `7` | `577` / `2,240` |
| **`N = 100`** | `640.00` (`640`) | `664.88` (`rho=62.9`) | `268.8` | `892.0` | `2176.0` | `10` | `973` / `2,240` |
| **`N = 140`** | `731.61` (`732`) | `764.73` (`rho=71.1`) | `307.3` | `1011.1` | `2487.5` | `10` | `1,274` / `2,240` |

---

## 3. Building Growth, Policy Density & Multi-Layer Graph Stress

| Cohort `N` | Day-100 Buildings | Bld / Agent | Stress Policies (Day 100) | Canonical `130k//N` Seat AST Cap | Mean Fire / Refusal Density | Peak Trade Carts | Peak Signal Edges | Peak Comm Ribbons |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`N = 20`** | `65,075` | `3,253.8` | `511` (`88,403` AST) | `6,500` nodes/seat (`511` pol cap) | `75.8%` / `6.1%` | `110` | `78` | `98` |
| **`N = 50`** | `143,328` | `2,866.6` | `1,232` (`213,136` AST) | `2,600` nodes/seat (`541` pol cap) | `76.0%` / `11.4%` | `260` | `195` | `746` |
| **`N = 100`** | `260,496` | `2,605.0` | `2,396` (`414,508` AST) | `1,300` nodes/seat (`541` pol cap) | `75.6%` / `14.6%` | `499` | `390` | `2,316` |
| **`N = 140`** | `348,156` | `2,486.8` | `3,309` (`572,457` AST) | `928` nodes/seat (`541` pol cap) | `76.2%` / `16.4%` | `685` | `546` | `3,410` |

**Engine AST Budget Finding (`eridu/machine.py:30`):** Under the untouched fixed settlement ceiling
`NODE_BUDGET_PER_DAY = 130,000`, per-seat budget drops from `6,500` nodes at `N=20` to `1,300` at `N=100`
and `928` at `N=140`. Full `N=20`-complexity policies at `N=100` (`414,508` AST nodes, `3.19x` cap) and
`N=140` (`572,457` AST nodes, `4.40x` cap) exceed the fixed cap substantially, meaning E12 mega-city runs
must either scale the settlement AST budget with `N` (e.g., via `fast_sim` C/Rust evaluation) or rely heavily on shared Library reuse.

---

## 4. Exact Payload Byte Sizes, Gzip Ratios & Browser Decode Memory Projections

| Cohort `N` | 18-Frame Raw JSON | 18-Frame Gzip (lvl 6) | Gzip Ratio | Peak 1-Day Frame (Raw / Gzip) | Full 100d Monolithic Gzip (Proj.) | `.epack-v2` Interned 18f Gzip (Proj.) |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`N = 20`** | `14.77 MiB (15,486,754 B)` | `1.75 MiB (1,833,077 B)` (PASS) | `8.45x` | `0.97 MiB` / `117.6 KiB` | `9.06 MiB` | `0.47 MiB` (PASS) |
| **`N = 50`** | `35.59 MiB (37,319,130 B)` | `4.18 MiB (4,387,317 B)` (OVER 3.5 MB) | `8.51x` | `2.34 MiB` / `279.7 KiB` | `21.69 MiB` | `1.13 MiB` (PASS) |
| **`N = 100`** | `69.27 MiB (72,630,289 B)` | `8.13 MiB (8,527,579 B)` (OVER 3.5 MB) | `8.52x` | `4.57 MiB` / `543.5 KiB` | `42.16 MiB` | `2.21 MiB` (PASS) |
| **`N = 140`** | `95.75 MiB (100,396,495 B)` | `11.23 MiB (11,777,847 B)` (OVER 3.5 MB) | `8.52x` | `6.31 MiB` / `750.5 KiB` | `58.23 MiB` | `3.07 MiB` (PASS) |

### Decode Latency & Browser Memory Footprint (V8 Heap + WebGL VRAM)

| Cohort `N` | Gzip Decompress (Py) | JSON Parse (Py) | Python Peak (`tracemalloc`) | V8 18f Resident / Peak Decode | V8 100d Monolithic Peak (Proj.) | V8 Stream LRU-8 Cache | WebGL GPU VRAM (Proj.) |
| :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`N = 20`** | `95.9 ms` | `480.9 ms` | `70.9 MiB` | `47.3` / `78.5 MiB` | `431.1 MiB` | `24.9 MiB` | `70.5 MiB` |
| **`N = 50`** | `142.6 ms` | `1340.6 ms` | `170.8 MiB` | `113.9` / `189.2 MiB` | `1038.7 MiB` | `60.0 MiB` | `75.7 MiB` |
| **`N = 100`** | `322.6 ms` | `1598.5 ms` | `332.3 MiB` | `221.7` / `368.3 MiB` | `2021.5 MiB` | `117.0 MiB` | `83.9 MiB` |
| **`N = 140`** | `373.9 ms` | `2677.3 ms` | `459.2 MiB` | `306.4` / `509.1 MiB` | `2794.2 MiB` | `161.5 MiB` | `90.1 MiB` |

**Payload Architecture Bottleneck:** Compiled policy circuits represent `89.3%` of Day-100 frame JSON bytes (`N=140`).
Loading a monolithic 100-day `.epack` for `N=100` (`1.97 GiB`) or `N=140` (`2.73 GiB`) spikes transient
browser decode RAM into multi-gigabyte tab-crash territory. Switching `N >= 50` runs to **per-day lazy gzip chunks +
run-level interned policy AST dictionaries (`.epack-v2`) + an LRU-8 decoded frame cache** cuts peak browser memory by **17.3x**
(`161.5 MiB` at `N=140`) and keeps the 18-frame fast-start pack strictly below `bundle-budget.test.ts`'s `3.5 MB` cap.

---

## 5. WebGL Viewer `InstancedMesh` & GPU Budget Headroom Audit

Every capacity below is audited directly against verified source constants in `Eridu/viewer/src/prototype/`:

| Viewer Buffer / Budget | Source | Cap | `N=20` Util | `N=50` Util | `N=100` Util | `N=140` Demand (Headroom) | `N=140` Status |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `architecture.MAX_AGENTS` | `architecture.ts:114` | `140` | `14%` | `36%` | `71%` | `140` (`+0`) | TIGHT |
| `scene.MAX_MIND_LIGHTS` | `scene.ts:1250` | `128` | `16%` | `39%` | `78%` | `140` (`-12`) | **OVERFLOW** |
| `architecture.guildPlazaMesh` | `architecture.ts:3194` | `144` | `15%` | `35%` | `70%` | `141` (`+3`) | TIGHT |
| `architecture.MAX_BLOCKS` | `architecture.ts:3277` | `2,240` | `14%` | `26%` | `43%` | `1,274` (`+966`) | OK |
| `architecture.compoundPlinthMesh` | `architecture.ts:3803` | `3,920` | `9%` | `15%` | `28%` | `1,499` (`+2,421`) | OK |
| `architecture.houseL4` | `architecture.ts:3600` | `4,480` | `12%` | `7%` | `13%` | `840` (`+3,640`) | OK |
| `architecture.decorStreetLamp` | `architecture.ts:3729` | `512` | `25%` | `63%` | `127%` (!) | `910` (`-398`) | **OVERFLOW** |
| `architecture.citadelApronInst` | `architecture.ts:4867` | `128` | `20%` | `47%` | `88%` (*) | `149` (`-21`) | **OVERFLOW** |
| `motion.MAX_CARTS` | `motion.ts:138` | `92` | `120%` (!) | `283%` (!) | `542%` (!) | `685` (`-593`) | **OVERFLOW** |
| `motion.MAX_GIFT_RIDERS` | `motion.ts:139` | `36` | `64%` | `125%` (!) | `233%` (!) | `109` (`-73`) | **OVERFLOW** |
| `motion.MAX_WALKERS` | `motion.ts:140` | `160` | `25%` | `62%` | `125%` (!) | `280` (`-120`) | **OVERFLOW** |
| `motion.MAX_COVERAGE` | `motion.ts:144` | `140` | `14%` | `36%` | `71%` | `140` (`+0`) | TIGHT |
| `motion.MAX_SIGNAL_MARKERS` | `motion.ts:1635` | `160` | `49%` | `122%` (!) | `244%` (!) | `546` (`-386`) | **OVERFLOW** |
| `motion.MAX_SIGNAL_PACKETS` | `motion.ts:1669` | `240` | `45%` | `114%` (!) | `228%` (!) | `764` (`-524`) | **OVERFLOW** |
| `motion.MAX_CONDUIT_SEGS` | `motion.ts:1730` | `360` | `52%` | `130%` (!) | `260%` (!) | `1,310` (`-950`) | **OVERFLOW** |
| `motion.MAX_CONDUIT_PULSES` | `motion.ts:1731` | `420` | `52%` | `130%` (!) | `260%` (!) | `1,529` (`-1,109`) | **OVERFLOW** |
| `trade_pipelines.MAX_PIPELINE_CHEVRONS` | `trade-pipelines.ts:61` | `1,400` | `41%` | `97%` (*) | `185%` (!) | `3,266` (`-1,866`) | **OVERFLOW** |
| `message_ribbons.MAX_RIBBONS` | `stage/message-ribbons.ts:62` | `512` | `19%` | `146%` (!) | `452%` (!) | `3,410` (`-2,898`) | **OVERFLOW** |
| `message_ribbons.MAX_ENVELOPES` | `stage/message-ribbons.ts:63` | `512` | `10%` | `13%` | `33%` | `246` (`+266`) | OK |
| `message_ribbons.MAX_VOICE_RINGS` | `stage/message-ribbons.ts:64` | `256` | `12%` | `39%` | `70%` | `218` (`+38`) | TIGHT |
| `message_ribbons.MAX_STELES` | `stage/message-ribbons.ts:65` | `160` | `12%` | `31%` | `62%` | `140` (`+20`) | TIGHT |
| `me_dials.ME_DIALS_MAX_AGENTS` | `policy/me-dials-3d.ts:24` | `160` | `12%` | `31%` | `62%` | `140` (`+20`) | TIGHT |
| `me_dials.ME_DIALS_MAX_PIPS` | `policy/me-dials-3d.ts:26` | `1,920` | `12%` | `31%` | `62%` | `1,680` (`+240`) | TIGHT |
| `agent_tokens.MAX_AGENT_SEAT_SLOTS` | `stage/seat-texture.ts:37` | `254` | `8%` | `20%` | `39%` | `140` (`+114`) | OK |
| `living_city.MAX_LANTERNS` | `living-city.ts:1032` | `1,600` | `22%` | `56%` | `112%` (!) | `2,520` (`-920`) | **OVERFLOW** |
| `groves.tree_canopy` | `groves.ts:202` | `1,536` | `16%` | `39%` | `78%` | `1,680` (`-144`) | **OVERFLOW** |
| `gpu_budget.maxDrawCalls` | `perf/gpu-budget-monitor.ts:52` | `320` | `51%` | `72%` | `94%` (*) | `360` (`-40`) | **OVERFLOW** |
| `gpu_budget.maxTriangles` | `perf/gpu-budget-monitor.ts:53` | `1,500,000` | `80%` | `68%` | `120%` (!) | `2,402,170` (`-902,170`) | **OVERFLOW** |
| `bundle_budget.maxAllowedEpackBytes` | `perf/bundle-budget.test.ts:28` | `3,500,000` | `52%` | `125%` (!) | `244%` (!) | `11,777,847` (`-8,277,847`) | **OVERFLOW** |

### Critical Buffer Overflows Identified Before E12 Launch

1. **`scene.MAX_MIND_LIGHTS = 128` (`scene.ts:1250`):** Hard silent truncation at `N = 140` (`140 > 128`, headroom `-12`). Raise to `160` (matching `ME_DIALS_MAX_AGENTS`) or `256`.
2. **`architecture.citadelApronInst / citadelPlinthInst = 128` (`architecture.ts:4867`):** Tight at `N = 100` (`88%` utilization) and overflows at `N = 140` (`149` / `128`, headroom `-21`). Raise to `512` or pool dynamically.
3. **`motion.MAX_CARTS = 92`, `MAX_GIFT_RIDERS = 36`, `MAX_WALKERS = 160` (`motion.ts:138-140`):** Overflows by `5x-8x` at `N = 100..140`. Keep GPU draw cost flat via **frustum + camera-distance Top-K prioritization** (`<= 128` live carts, `<= 160` walkers inside `walker_cull_alt`) rather than blindly enlarging instance arrays.
4. **`motion.MAX_SIGNAL_*` (`160..420`) & `trade_pipelines.MAX_PIPELINE_CHEVRONS = 1,400`:** Saturate cleanly above `N = 50`. Enforce corridor aggregation + Top-K volume filtering (`<= 140` signal routes in overview; full edges only when focused on a single seat).
5. **`message_ribbons.MAX_RIBBONS = 512` & `MAX_ENVELOPES = 512` (`stage/message-ribbons.ts:62-63`):** At `N = 140`, just 4 simultaneous broadcasts emit `556` rays (`> 512`!). Keep `MAX_OVERVIEW_COMM_BUNDLES = 12` active for overview and replace raw all-to-all broadcast rays with single expanding `voiceRingMesh` pulses when `N >= 50`.
6. **`gpu_budget.maxTriangles = 1,500,000` & `maxDrawCalls = 320` (`gpu-budget-monitor.ts:52-53`):** Currently breached at `N = 100` (`1,792,850` tris) and `N = 140` (`2,402,170` tris, `360` draw calls) because `architecture.ts:5377` clamps `if (activeView === 'city') altitude = Math.min(379, altitude)`, blocking `macro_regional` massing during wide pulls.

---

## 6. Recommended Scale-Adaptive LOD & Culling Cutoffs (`N = 100+` Cities)

To keep `N = 100` (`R = 640`, `MAX_DIST = 2,176`) and `N = 140` (`R = 732`, `MAX_DIST = 2,487`) locked
inside `drawCalls <= 320`, `triangles <= 1,500,000`, and `<= 18.18 ms` (dev GPU) / `<= 33.33 ms` (iGPU):

| Parameter | `N = 20` (Current) | `N = 50` (Rec.) | `N = 100` (Rec.) | `N = 140` (Rec.) |
| :--- | :---: | :---: | :---: | :---: |
| `street_full` max altitude | `92u` | `78u` | `69u` | `65u` |
| `district_clean` max altitude | `165u` | `147u` | `135u` | `129u` |
| `wide_landmarks` max / `macro_regional` min | `380u` | `355u` | `461u` | `527u` |
| Unlock `city`-view `macro_regional` massing | Disabled (`< 380u` clamp) | `355u` | `461u` | `527u` |
| Micro decor cull (`decorStreetLamp`, `stalls`) | `118u` | `98u` | `86u` | `80u` |
| Medium decor cull (`gazebos`, `barges`) | `185u` | `161u` | `145u` | `138u` |
| Walker / pedestrian cull (`WALKER_CULL_ALT`) | `112u` | `91u` | `78u` | `72u` |
| Agent 3D avatar -> `i`-Pawn switch altitude | `260u` | `227u` | `204u` | `194u` |
| Street detail bubble radius (`detailRadius`) | `92u` | `80u` | `72u` | `69u` |
| Directional shadow-caster cutoff radius | `360u` | `408u` | `452u` | `479u` |
| Viewport Top-K active carts cap | `92` | `92` | `128` | `128` |
| Viewport Top-K signal routes cap | `80` | `120` | `140` | `140` |
| Viewport Top-K comm ribbons cap | `128` | `192` | `256` | `256` |
| Post-opt interactive draw calls (est.) | `164 / 320` | `215 / 320` | `245 / 320` | `285 / 320` |
| Post-opt interactive triangles (est.) | `1,193,800 / 1.5M` | `820,000 / 1.5M` | `980,000 / 1.5M` | `1,240,000 / 1.5M` |

### Concrete Viewer Implementation Checklist for `N = 100+` Mega-Cities

1. **Lift `city`-View Macro Clamp for `N >= 50`:** Replace `if (activeView === 'city') altitude = Math.min(379, altitude)` in `architecture.ts:5377` with `const macroAlt = nSeats >= 50 ? Math.min(540, Math.max(320, Math.round(0.72 * plan.R))) : Infinity;` so wide camera pulls (`355u+` at `N=50`, `461u+` at `N=100`, `527u+` at `N=140`) cleanly transition individual lots to `macroMassingMesh` + `macro_landmark` Citadels/Ziggurats.
2. **Raise `MAX_MIND_LIGHTS` (`128 -> 256`) and `citadelApronInst`/`citadelPlinthInst` (`128 -> 512`):** Prevents silent geometry truncation at `N = 140`.
3. **Frustum-Prioritized Top-K Overlay Budgets:** Sort live carts, signal conduits, and message ribbons by camera-frustum visibility and trade/firing weight before populating fixed `InstancedMesh` buffers (`<= 128` carts, `<= 140` signal routes, `<= 256` ribbons), and collapse multi-agent broadcasts into single `voiceRingMesh` pulses at `N >= 50`.
4. **`.epack-v2` Policy-Interned + Lazy Per-Day Streaming:** Store immutable policy AST circuits once per run (`policyDictionary`) and fetch day deltas lazily into an `LRU-8` frame cache, keeping `N=140` fast-start downloads under `3.5 MB` and browser heap under `200 MiB`.
