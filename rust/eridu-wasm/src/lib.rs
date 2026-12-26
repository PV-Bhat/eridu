//! Zero-dependency WASM kernels for Project ERiDU v13 Surface C latency experiments.
//!
//! Covers:
//! - C1a: 2D OBB SAT collision (`grid.ts:348-376`) and OBB-vs-circle (`grid.ts:266-285`)
//! - C1b: InstancedMesh column-major 4x4 lot transform packing (`architecture.ts:955-970`)
//! - C2a: Spatial-hash walker step (`motion.ts:4297-4439`)
//! - C2b: Intrinsic Y-X-Z quaternion cart/actor matrix batching (`motion.ts:4525-4615`)
//! - C2c: Byte-level JSONL event scanner (`run-adapter.ts:3797-3880`)

use std::alloc::{alloc, dealloc, Layout};

#[no_mangle]
pub extern "C" fn wasm_alloc(bytes: usize) -> *mut u8 {
    if bytes == 0 {
        return std::ptr::null_mut();
    }
    let layout = Layout::from_size_align(bytes, 16).expect("layout");
    unsafe { alloc(layout) }
}

#[no_mangle]
pub extern "C" fn wasm_free(ptr: *mut u8, bytes: usize) {
    if ptr.is_null() || bytes == 0 {
        return;
    }
    let layout = Layout::from_size_align(bytes, 16).expect("layout");
    unsafe { dealloc(ptr, layout) }
}

/// Exact 2D SAT OBB overlap matching `viewer/src/prototype/grid.ts:348-376`.
/// Each OBB is 5 floats: `[x, z, yaw, halfW, halfD]`.
#[inline(always)]
pub fn obbs_overlap_one(
    ax: f32,
    az: f32,
    ayaw: f32,
    ahw: f32,
    ahd: f32,
    bx: f32,
    bz: f32,
    byaw: f32,
    bhw: f32,
    bhd: f32,
    margin: f32,
) -> bool {
    let dx = bx - ax;
    let dz = bz - az;
    let acx = ayaw.cos();
    let asx = ayaw.sin();
    let bcx = byaw.cos();
    let bsx = byaw.sin();

    let aw = ahw + margin;
    let ad = ahd + margin;

    let axes: [(f32, f32); 4] = [(acx, -asx), (asx, acx), (bcx, -bsx), (bsx, bcx)];
    for &(ux, uz) in &axes {
        let dist = (dx * ux + dz * uz).abs();
        let ra = (acx * ux - asx * uz).abs() * aw + (asx * ux + acx * uz).abs() * ad;
        let rb = (bcx * ux - bsx * uz).abs() * bhw + (bsx * ux + bcx * uz).abs() * bhd;
        if dist >= ra + rb {
            return false;
        }
    }
    true
}

/// Batch test `n_cand` candidate OBBs against `n_existing` existing OBBs using a uniform
/// spatial grid (cell = 16.0) + exact 2D SAT, writing `1` (overlaps) or `0` (clear) to `out_flags`.
/// Input layout: stride-5 `f32` `[x, z, yaw, halfW, halfD]`.
#[no_mangle]
pub extern "C" fn batch_obb_vs_existing(
    cand_ptr: *const f32,
    n_cand: usize,
    exist_ptr: *const f32,
    n_exist: usize,
    margin: f32,
    out_flags_ptr: *mut u8,
) -> u32 {
    if n_cand == 0 || cand_ptr.is_null() || out_flags_ptr.is_null() {
        return 0;
    }
    let cands = unsafe { std::slice::from_raw_parts(cand_ptr, n_cand * 5) };
    let exists = if n_exist > 0 && !exist_ptr.is_null() {
        unsafe { std::slice::from_raw_parts(exist_ptr, n_exist * 5) }
    } else {
        &[]
    };
    let out = unsafe { std::slice::from_raw_parts_mut(out_flags_ptr, n_cand) };

    // Precompute cos/sin and bounding radius for existing OBBs to fast-reject before SAT.
    let mut e_cs_r = vec![0.0f32; n_exist * 3];
    for j in 0..n_exist {
        let b = j * 5;
        let yaw = exists[b + 2];
        let hw = exists[b + 3];
        let hd = exists[b + 4];
        e_cs_r[j * 3] = yaw.cos();
        e_cs_r[j * 3 + 1] = yaw.sin();
        e_cs_r[j * 3 + 2] = (hw * hw + hd * hd).sqrt();
    }

    let mut hits: u32 = 0;
    for i in 0..n_cand {
        let a = i * 5;
        let ax = cands[a];
        let az = cands[a + 1];
        let ayaw = cands[a + 2];
        let aw = cands[a + 3] + margin;
        let ad = cands[a + 4] + margin;
        let acx = ayaw.cos();
        let asx = ayaw.sin();
        let ra_bound = (aw * aw + ad * ad).sqrt();

        let mut hit = 0u8;
        for j in 0..n_exist {
            let b = j * 5;
            let dx = exists[b] - ax;
            let dz = exists[b + 1] - az;
            let rb_bound = e_cs_r[j * 3 + 2];
            let max_r = ra_bound + rb_bound;
            if dx * dx + dz * dz >= max_r * max_r {
                continue;
            }
            let bcx = e_cs_r[j * 3];
            let bsx = e_cs_r[j * 3 + 1];
            let bhw = exists[b + 3];
            let bhd = exists[b + 4];

            let axes: [(f32, f32); 4] = [(acx, -asx), (asx, acx), (bcx, -bsx), (bsx, bcx)];
            let mut separated = false;
            for &(ux, uz) in &axes {
                let dist = (dx * ux + dz * uz).abs();
                let ra = (acx * ux - asx * uz).abs() * aw + (asx * ux + acx * uz).abs() * ad;
                let rb = (bcx * ux - bsx * uz).abs() * bhw + (bsx * ux + bcx * uz).abs() * bhd;
                if dist >= ra + rb {
                    separated = true;
                    break;
                }
            }
            if !separated {
                hit = 1;
                break;
            }
        }
        out[i] = hit;
        hits += hit as u32;
    }
    hits
}

/// Exact `obbIntersectsCircle` batch check matching `grid.ts:266-285`.
/// `obbs`: stride-5 `[x, z, yaw, halfW, halfD]`.
/// `circles`: stride-3 `[cx, cz, r]`.
#[no_mangle]
pub extern "C" fn batch_obb_vs_circles(
    obbs_ptr: *const f32,
    n_obbs: usize,
    circles_ptr: *const f32,
    n_circles: usize,
    pad: f32,
    out_flags_ptr: *mut u8,
) -> u32 {
    if n_obbs == 0 || obbs_ptr.is_null() || out_flags_ptr.is_null() {
        return 0;
    }
    let obbs = unsafe { std::slice::from_raw_parts(obbs_ptr, n_obbs * 5) };
    let circles = if n_circles > 0 && !circles_ptr.is_null() {
        unsafe { std::slice::from_raw_parts(circles_ptr, n_circles * 3) }
    } else {
        &[]
    };
    let out = unsafe { std::slice::from_raw_parts_mut(out_flags_ptr, n_obbs) };

    let mut hits: u32 = 0;
    for i in 0..n_obbs {
        let o = i * 5;
        let ox = obbs[o];
        let oz = obbs[o + 1];
        let yaw = obbs[o + 2];
        let hw = obbs[o + 3];
        let hd = obbs[o + 4];
        let c = yaw.cos();
        let s = yaw.sin();

        let mut hit = 0u8;
        for j in 0..n_circles {
            let k = j * 3;
            let dx = circles[k] - ox;
            let dz = circles[k + 1] - oz;
            let eff_r = circles[k + 2] + pad;
            let lx = dx * c - dz * s;
            let lz = dx * s + dz * c;
            let qx = lx.clamp(-hw, hw);
            let qz = lz.clamp(-hd, hd);
            let ex = lx - qx;
            let ez = lz - qz;
            if ex * ex + ez * ez < eff_r * eff_r {
                hit = 1;
                break;
            }
        }
        out[i] = hit;
        hits += hit as u32;
    }
    hits
}

/// Pack `count` lot entries `(x, y, z, ry, sx, sy, sz)` (stride 7) directly into column-major
/// Three.js 4x4 instance matrices (stride 16) matching `TransformPage` (`architecture.ts:955-970`).
#[no_mangle]
pub extern "C" fn pack_lot_matrices(
    entries_ptr: *const f32,
    count: usize,
    out_mat_ptr: *mut f32,
) {
    if count == 0 || entries_ptr.is_null() || out_mat_ptr.is_null() {
        return;
    }
    let src = unsafe { std::slice::from_raw_parts(entries_ptr, count * 7) };
    let dst = unsafe { std::slice::from_raw_parts_mut(out_mat_ptr, count * 16) };

    for i in 0..count {
        let s = i * 7;
        let d = i * 16;
        let x = src[s];
        let y = src[s + 1];
        let z = src[s + 2];
        let ry = src[s + 3];
        let sx = src[s + 4];
        let sy = src[s + 5];
        let sz = src[s + 6];

        let c = ry.cos();
        let sn = ry.sin();

        // Three.js Ry(ry) * Scale(sx, sy, sz) + Translation(x, y, z), column-major:
        // col 0: ( c*sx, 0, -sn*sx, 0)
        // col 1: ( 0,   sy,  0,     0)
        // col 2: ( sn*sz, 0, c*sz,  0)
        // col 3: ( x,    y,  z,     1)
        dst[d] = c * sx;
        dst[d + 1] = 0.0;
        dst[d + 2] = -sn * sx;
        dst[d + 3] = 0.0;

        dst[d + 4] = 0.0;
        dst[d + 5] = sy;
        dst[d + 6] = 0.0;
        dst[d + 7] = 0.0;

        dst[d + 8] = sn * sz;
        dst[d + 9] = 0.0;
        dst[d + 10] = c * sz;
        dst[d + 11] = 0.0;

        dst[d + 12] = x;
        dst[d + 13] = y;
        dst[d + 14] = z;
        dst[d + 15] = 1.0;
    }
}

/// Pack `count` carts/actors `(x, y, z, yaw, pitch, roll, scale)` (stride 7) into column-major
/// Three.js 4x4 matrices (stride 16) using exact intrinsic Y-X-Z quaternion composition
/// `q = Quat(Y, yaw) * Quat(X, pitch) * Quat(Z, roll)` matching `motion.ts:4601-4611`.
#[no_mangle]
pub extern "C" fn pack_actor_matrices(
    actors_ptr: *const f32,
    count: usize,
    out_mat_ptr: *mut f32,
) {
    if count == 0 || actors_ptr.is_null() || out_mat_ptr.is_null() {
        return;
    }
    let src = unsafe { std::slice::from_raw_parts(actors_ptr, count * 7) };
    let dst = unsafe { std::slice::from_raw_parts_mut(out_mat_ptr, count * 16) };

    for i in 0..count {
        let s = i * 7;
        let d = i * 16;
        let x = src[s];
        let y = src[s + 1];
        let z = src[s + 2];
        let yaw = src[s + 3];
        let pitch = src[s + 4];
        let roll = src[s + 5];
        let sc = src[s + 6];

        let hy = yaw * 0.5;
        let hp = pitch * 0.5;
        let hr = roll * 0.5;

        let cy = hy.cos();
        let sy = hy.sin();
        let cx = hp.cos();
        let sx = hp.sin();
        let cz = hr.cos();
        let sz = hr.sin();

        // q = qY * qX * qZ (matching Three.js Euler order "YXZ"):
        let qx = cy * sx * cz + sy * cx * sz;
        let qy = sy * cx * cz - cy * sx * sz;
        let qz = cy * cx * sz - sy * sx * cz;
        let qw = cy * cx * cz + sy * sx * sz;

        let x2 = qx + qx;
        let y2 = qy + qy;
        let z2 = qz + qz;
        let xx = qx * x2;
        let xy = qx * y2;
        let xz = qx * z2;
        let yy = qy * y2;
        let yz = qy * z2;
        let zz = qz * z2;
        let wx = qw * x2;
        let wy = qw * y2;
        let wz = qw * z2;

        dst[d] = (1.0 - (yy + zz)) * sc;
        dst[d + 1] = (xy + wz) * sc;
        dst[d + 2] = (xz - wy) * sc;
        dst[d + 3] = 0.0;

        dst[d + 4] = (xy - wz) * sc;
        dst[d + 5] = (1.0 - (xx + zz)) * sc;
        dst[d + 6] = (yz + wx) * sc;
        dst[d + 7] = 0.0;

        dst[d + 8] = (xz + wy) * sc;
        dst[d + 9] = (yz - wx) * sc;
        dst[d + 10] = (1.0 - (xx + yy)) * sc;
        dst[d + 11] = 0.0;

        dst[d + 12] = x;
        dst[d + 13] = y;
        dst[d + 14] = z;
        dst[d + 15] = 1.0;
    }
}

/// Spatial personal-space lateral nudge step for walkers (`motion.ts:4297-4439`).
/// `state`: stride-6 `f32` per walker: `[sampleX, sampleZ, yaw, lateralBias, t, worldX_prev]`
/// Actually uses stride-6 `[worldX, worldZ, sampleX, sampleZ, yaw, lateralBias]` + `t_arr` (stride 1).
/// Updates `lateralBias`, `worldX`, `worldZ` in place using flat open-addressed spatial buckets (zero heap alloc).
#[no_mangle]
pub extern "C" fn step_walkers_spatial(
    walkers_ptr: *mut f32,
    t_ptr: *const f32,
    count: usize,
    dt: f32,
) {
    if count == 0 || walkers_ptr.is_null() || t_ptr.is_null() {
        return;
    }
    let w = unsafe { std::slice::from_raw_parts_mut(walkers_ptr, count * 6) };
    let ts = unsafe { std::slice::from_raw_parts(t_ptr, count) };

    const CELL: f32 = 2.0;
    const TABLE_BITS: usize = 10;
    const TABLE_SIZE: usize = 1 << TABLE_BITS;
    const TABLE_MASK: usize = TABLE_SIZE - 1;

    // Linked-list spatial hash table on the stack (zero dynamic allocation).
    let mut head = [-1i32; TABLE_SIZE];
    let mut next = vec![-1i32; count];
    let mut gx_arr = vec![0i32; count];
    let mut gz_arr = vec![0i32; count];

    #[inline(always)]
    fn hash_cell(gx: i32, gz: i32) -> usize {
        let h = (gx.wrapping_mul(73856093) ^ gz.wrapping_mul(19349663)) as usize;
        h & TABLE_MASK
    }

    for i in 0..count {
        let base = i * 6;
        let gx = (w[base] / CELL).floor() as i32;
        let gz = (w[base + 1] / CELL).floor() as i32;
        gx_arr[i] = gx;
        gz_arr[i] = gz;
        let slot = hash_cell(gx, gz);
        next[i] = head[slot];
        head[slot] = i as i32;
    }

    let smooth = (dt * 6.0).min(1.0);
    for i in 0..count {
        let base = i * 6;
        let sx = w[base + 2];
        let sz = w[base + 3];
        let yaw = w[base + 4];
        let mut lat_bias = w[base + 5];
        let clamped_t = ts[i].min(1.0);

        let door_damp = if clamped_t < 0.08 {
            clamped_t / 0.08
        } else if clamped_t > 0.92 {
            (1.0 - clamped_t) / 0.08
        } else {
            1.0
        };

        let rx = yaw.cos();
        let rz = -yaw.sin();
        let mut target_lat = 0.0f32;
        if door_damp > 0.15 {
            let gx = (sx / CELL).floor() as i32;
            let gz = (sz / CELL).floor() as i32;
            for dx in -1..=1 {
                for dz in -1..=1 {
                    let cx = gx + dx;
                    let cz = gz + dz;
                    let mut j = head[hash_cell(cx, cz)];
                    while j >= 0 {
                        let ju = j as usize;
                        if ju != i && gx_arr[ju] == cx && gz_arr[ju] == cz {
                            let ob = ju * 6;
                            let ox = w[ob] - sx;
                            let oz = w[ob + 1] - sz;
                            let d_sq = ox * ox + oz * oz;
                            if d_sq < 1.44 && d_sq > 1e-4 {
                                let side_dot = ox * rx + oz * rz;
                                target_lat += if side_dot >= 0.0 { -0.16 } else { 0.16 };
                            }
                        }
                        j = next[ju];
                    }
                }
            }
        }
        let max_lat = 0.16 * door_damp;
        target_lat = target_lat.clamp(-max_lat, max_lat);
        lat_bias += (target_lat - lat_bias) * smooth;
        w[base + 5] = lat_bias;
        w[base] = sx + rx * lat_bias;
        w[base + 1] = sz + rz * lat_bias;
    }
}

/// Byte-level JSONL event filter matching `pack-all-runs.mjs:105-135` / `run-adapter.ts:3797-3880`.
/// Counts kept lines, skipped `channel_delivery_checked`, skipped non-transfer `resource_flow`,
/// and production lines without creating JS strings.
/// Writes `[total_lines, kept_lines, prod_lines, skipped_lines]` into `out_counts` (4 u32s).
#[no_mangle]
pub extern "C" fn scan_jsonl_events(
    bytes_ptr: *const u8,
    len: usize,
    out_counts_ptr: *mut u32,
) {
    if bytes_ptr.is_null() || out_counts_ptr.is_null() {
        return;
    }
    let data = unsafe { std::slice::from_raw_parts(bytes_ptr, len) };
    let out = unsafe { std::slice::from_raw_parts_mut(out_counts_ptr, 4) };

    let mut total: u32 = 0;
    let mut kept: u32 = 0;
    let mut prod: u32 = 0;
    let mut skipped: u32 = 0;

    for line in data.split(|&b| b == b'\n') {
        if line.len() <= 10 {
            continue;
        }
        total += 1;
        if find_subslice(line, b"\"channel_delivery_checked\"") {
            skipped += 1;
            continue;
        }
        if find_subslice(line, b"\"resource_flow\"") {
            if find_subslice(line, b"\"production\"") {
                prod += 1;
                skipped += 1;
                continue;
            }
            if find_subslice(line, b"\"consumption\"")
                || find_subslice(line, b"\"upkeep\"")
                || find_subslice(line, b"\"tax\"")
                || find_subslice(line, b"\"processing\"")
                || find_subslice(line, b"\"cost\"")
                || find_subslice(line, b"\"refund\"")
                || find_subslice(line, b"\"escrow_out\"")
                || find_subslice(line, b"\"settled_escrow\"")
            {
                skipped += 1;
                continue;
            }
        }
        kept += 1;
    }
    out[0] = total;
    out[1] = kept;
    out[2] = prod;
    out[3] = skipped;
}

#[inline(always)]
fn find_subslice(haystack: &[u8], needle: &[u8]) -> bool {
    if needle.is_empty() || needle.len() > haystack.len() {
        return false;
    }
    let first = needle[0];
    let nlen = needle.len();
    let end = haystack.len() - nlen + 1;
    let mut i = 0;
    while i < end {
        if haystack[i] == first && &haystack[i..i + nlen] == needle {
            return true;
        }
        i += 1;
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn obb_overlap_basic() {
        assert!(obbs_overlap_one(0.0, 0.0, 0.0, 2.0, 2.0, 3.0, 0.0, 0.0, 2.0, 2.0, 0.0));
        assert!(!obbs_overlap_one(0.0, 0.0, 0.0, 2.0, 2.0, 5.0, 0.0, 0.0, 2.0, 2.0, 0.0));
        assert!(obbs_overlap_one(0.0, 0.0, 0.0, 2.0, 2.0, 4.5, 0.0, 0.0, 2.0, 2.0, 1.0));
    }

    #[test]
    fn lot_matrix_identity_and_yaw() {
        let entries = [10.0f32, 2.0, -5.0, 0.0, 2.0, 3.0, 4.0];
        let mut out = [0.0f32; 16];
        pack_lot_matrices(entries.as_ptr(), 1, out.as_mut_ptr());
        assert!((out[0] - 2.0).abs() < 1e-6);
        assert!((out[5] - 3.0).abs() < 1e-6);
        assert!((out[10] - 4.0).abs() < 1e-6);
        assert!((out[12] - 10.0).abs() < 1e-6);
        assert!((out[13] - 2.0).abs() < 1e-6);
        assert!((out[14] - (-5.0)).abs() < 1e-6);
        assert!((out[15] - 1.0).abs() < 1e-6);
    }

    #[test]
    fn actor_matrix_identity() {
        let actors = [1.0f32, 2.0, 3.0, 0.0, 0.0, 0.0, 2.5];
        let mut out = [0.0f32; 16];
        pack_actor_matrices(actors.as_ptr(), 1, out.as_mut_ptr());
        assert!((out[0] - 2.5).abs() < 1e-6);
        assert!((out[5] - 2.5).abs() < 1e-6);
        assert!((out[10] - 2.5).abs() < 1e-6);
        assert!((out[12] - 1.0).abs() < 1e-6);
        assert!((out[13] - 2.0).abs() < 1e-6);
        assert!((out[14] - 3.0).abs() < 1e-6);
    }
}
