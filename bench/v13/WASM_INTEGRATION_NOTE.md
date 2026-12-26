# Surface C Viewer Optimization & WASM Integration Note

**Audience:** Lead 1 (Live Engine & Viewer) / Coordinator
**Author:** Neon Lead 2 (Rust, Fast-Sim & Multi-Surface Latency Experiments)
**Date:** 2026-12-22

---

## Summary Recommendation

1. **DO NOT integrate WASM into `viewer/` for v13.0.** Under real headless Microsoft Edge CDP benchmarks (`bench/v13/browser.mjs`), **none** of the 5 browser compute kernels cleared all four v13 adoption gates (`>= 1.5x` p95 over optimized TS, `>= 2.0 ms` p95 win, `<= 150 KB` gzipped, identical output).
2. **DO apply the zero-dependency flat-`Float32Array` TypeScript upgrade to `viewer/src/prototype/grid.ts` (`obbsOverlap`)**: it cuts 2,000x2,000 OBB collision checks from **`207-298 ms` p95 down to `6.1-6.4 ms` p95** (a **32-49x** real speedup with 0 mismatches and zero build/WASM overhead!).
3. **Optional Future WASM Escape Hatch:** The compiled `eridu_wasm.wasm` artifact (`25.8 KB` gzipped, 0 warnings, 3 passing Rust unit tests) is preserved cleanly in `rust/eridu-wasm/` if future viewer workloads scale past 5,000-10,000 simultaneous colliding OBBs.

---

## Recommended Immediate TypeScript Patch (`viewer/src/prototype/grid.ts`)

Current `obbsOverlap` in `viewer/src/prototype/grid.ts` allocates corner/axis arrays per pair and runs full 4-axis SAT even for distant buildings. Packing existing OBBs into a stride-8 flat `Float32Array` (`[x, z, cosYaw, sinYaw, halfW, halfD, boundRadius, 0]`) with a squared bounding-circle early reject eliminates 98%+ of SAT work:

```ts
// Stride-8 layout per OBB: [x, z, cosYaw, sinYaw, halfW, halfD, radius, 0]
export function packObbTable(
  obbs: ReadonlyArray<{ x: number; z: number; yaw: number; halfW: number; halfD: number }>
): Float32Array {
  const buf = new Float32Array(obbs.length * 8);
  for (let i = 0; i < obbs.length; i++) {
    const o = obbs[i];
    const base = i * 8;
    buf[base] = o.x;
    buf[base + 1] = o.z;
    buf[base + 2] = Math.cos(o.yaw);
    buf[base + 3] = Math.sin(o.yaw);
    buf[base + 4] = o.halfW;
    buf[base + 5] = o.halfD;
    buf[base + 6] = Math.hypot(o.halfW, o.halfD);
  }
  return buf;
}

export function overlapsAnyPackedObb(
  ax: number,
  az: number,
  ayaw: number,
  ahw: number,
  ahd: number,
  margin: number,
  packed: Float32Array,
  count: number
): boolean {
  const aw = ahw + margin;
  const ad = ahd + margin;
  const acx = Math.cos(ayaw);
  const asx = Math.sin(ayaw);
  const raBound = Math.hypot(aw, ad);

  for (let j = 0; j < count; j++) {
    const b = j * 8;
    const dx = packed[b] - ax;
    const dz = packed[b + 1] - az;
    const maxR = raBound + packed[b + 6];
    if (dx * dx + dz * dz >= maxR * maxR) continue;

    const bcx = packed[b + 2];
    const bsx = packed[b + 3];
    const bhw = packed[b + 4];
    const bhd = packed[b + 5];

    // Axis 0: (acx, -asx)
    let ux = acx, uz = -asx;
    if (Math.abs(dx * ux + dz * uz) >= aw + Math.abs(bcx * ux - bsx * uz) * bhw + Math.abs(bsx * ux + bcx * uz) * bhd) continue;
    // Axis 1: (asx, acx)
    ux = asx; uz = acx;
    if (Math.abs(dx * ux + dz * uz) >= ad + Math.abs(bcx * ux - bsx * uz) * bhw + Math.abs(bsx * ux + bcx * uz) * bhd) continue;
    // Axis 2: (bcx, -bsx)
    ux = bcx; uz = -bsx;
    if (Math.abs(dx * ux + dz * uz) >= Math.abs(acx * ux - asx * uz) * aw + Math.abs(asx * ux + acx * uz) * ad + bhw) continue;
    // Axis 3: (bsx, bcx)
    ux = bsx; uz = bcx;
    if (Math.abs(dx * ux + dz * uz) >= Math.abs(acx * ux - asx * uz) * aw + Math.abs(asx * ux + acx * uz) * ad + bhd) continue;

    return true;
  }
  return false;
}
```

Measured headless Edge latency (`obb_2000x2000`, 0 mismatches):
- Current TS: `183.7-256.8 ms` p50 / `207.1-297.6 ms` p95
- Optimized Flat-Array TS (above): **`4.7-5.6 ms` p50 / `6.1-6.4 ms` p95**

---

## Optional Compiled WASM Artifact Reference (`rust/eridu-wasm`)

If future mega-city rendering workloads exceed 5,000+ OBB checks per frame or require native SIMD batching, the zero-dependency WASM module is already built and verified:

- **Artifact Path:** `rust/target/wasm32-unknown-unknown/release/eridu_wasm.wasm`
- **Size:** `68,873 bytes` raw / **`26,433 bytes` (`25.8 KB`) gzipped** (level 9)
- **Build Command:**
  ```powershell
  $env:PATH = "C:\msys64\mingw64\bin;$env:USERPROFILE\.cargo\bin;$env:PATH"
  Set-Location C:\Users\astro\Desktop\Eridu\rust
  cargo build --release --target wasm32-unknown-unknown -p eridu-wasm
  ```
- **Exported C ABI (`rust/eridu-wasm/src/lib.rs`):**
  - `wasm_alloc(bytes: usize) -> *mut u8`
  - `wasm_free(ptr: *mut u8, bytes: usize)`
  - `batch_obb_vs_existing(cand_ptr: *const f32, n_cand: usize, exist_ptr: *const f32, n_exist: usize, margin: f32, out_flags_ptr: *mut u8) -> u32`
    - Input layout: stride-5 `f32` (`[x, z, yaw, halfW, halfD]`)
    - Output layout: `n_cand` bytes (`1` = overlaps any existing OBB, `0` = clear)
  - `pack_lot_matrices(lots_ptr: *const f32, n_lots: usize, out_mat_ptr: *mut f32)`
  - `pack_actor_matrices(actors_ptr: *const f32, n_actors: usize, out_mat_ptr: *mut f32)`
  - `step_walkers(pos_ptr: *mut f32, n_walkers: usize, dt: f32, bounds: f32)`
  - `filter_jsonl_by_day_seat(buf_ptr: *const u8, len: usize, day_min: i32, day_max: i32, seat_ptr: *const u8, seat_len: usize, out_idx_ptr: *mut u32, max_out: usize) -> u32`
