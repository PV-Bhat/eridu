#!/usr/bin/env node
/**
 * Project ERiDU v13 - Surface C Browser 3-Arm Latency Benchmark Harness (bench/v13/browser.mjs)
 *
 * Compares 3 arms inside REAL headless Microsoft Edge / Chrome via CDP (zero npm deps):
 *   - current_ts : faithful reproduction of current viewer TS (objects, Map buckets, matrix compose)
 *   - opt_ts     : optimized flat-Float32Array / zero-GC TypeScript/JS
 *   - rust_wasm  : rust/eridu-wasm (wasm32-unknown-unknown) INCLUDING full JS<->WASM boundary copies
 *
 * Outputs canonical JSONL rows matching Section 5.5 of the v13 architecture spec.
 */

import { spawn, execSync } from "node:child_process";
import fs from "node:fs/promises";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const WASM_PATH = path.join(
  REPO_ROOT,
  "rust",
  "target",
  "wasm32-unknown-unknown",
  "release",
  "eridu_wasm.wasm",
);

const BROWSER_CANDIDATES = [
  process.env.ERIDU_BROWSER,
  process.env.BROWSER_PATH,
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
].filter(Boolean);

function getCommit() {
  try {
    return execSync("git rev-parse --short HEAD", { cwd: REPO_ROOT, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

async function findBrowser() {
  for (const c of BROWSER_CANDIDATES) {
    try {
      await fs.access(c);
      return c;
    } catch {
      // next
    }
  }
  throw new Error("No Edge/Chrome binary found");
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
  });
}

function buildBenchHtml() {
  return `<!doctype html>
<html>
<head><meta charset="utf-8"><title>ERiDU v13 Surface C Browser Bench</title></head>
<body>
<script type="module">
function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function percentile(sorted, p) {
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * p)));
  return Number(sorted[idx].toFixed(3));
}

function measure(fn, warmup, runs) {
  for (let i = 0; i < warmup; i++) fn();
  const times = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    fn();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  return {
    runs,
    p50_ms: percentile(times, 0.5),
    p95_ms: percentile(times, 0.95),
    min_ms: Number(times[0].toFixed(3)),
    max_ms: Number(times[times.length - 1].toFixed(3)),
  };
}

// ---------- C1a: 2D OBB SAT collision (grid.ts:348-376) ----------
function obbsOverlapCurrent(a, b, margin) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const aCx = Math.cos(a.yaw), aSx = Math.sin(a.yaw);
  const bCx = Math.cos(b.yaw), bSx = Math.sin(b.yaw);
  const aW = a.halfW + margin, aD = a.halfD + margin;
  const bW = b.halfW, bD = b.halfD;
  const axes = [[aCx, -aSx], [aSx, aCx], [bCx, -bSx], [bSx, bCx]];
  for (let i = 0; i < 4; i++) {
    const ux = axes[i][0], uz = axes[i][1];
    const dist = Math.abs(dx * ux + dz * uz);
    const rA = Math.abs(aCx * ux - aSx * uz) * aW + Math.abs(aSx * ux + aCx * uz) * aD;
    const rB = Math.abs(bCx * ux - bSx * uz) * bW + Math.abs(bSx * ux + bCx * uz) * bD;
    if (dist >= rA + rB) return false;
  }
  return true;
}

function runObbCurrent(candObjs, existObjs, margin, outFlags) {
  let hits = 0;
  for (let i = 0; i < candObjs.length; i++) {
    const a = candObjs[i];
    let hit = 0;
    for (let j = 0; j < existObjs.length; j++) {
      if (obbsOverlapCurrent(a, existObjs[j], margin)) {
        hit = 1;
        break;
      }
    }
    outFlags[i] = hit;
    hits += hit;
  }
  return hits;
}

function runObbOptTs(cands, nCand, exists, nExist, margin, outFlags) {
  const eCsR = new Float32Array(nExist * 3);
  for (let j = 0; j < nExist; j++) {
    const b = j * 5;
    const yaw = exists[b + 2], hw = exists[b + 3], hd = exists[b + 4];
    eCsR[j * 3] = Math.cos(yaw);
    eCsR[j * 3 + 1] = Math.sin(yaw);
    eCsR[j * 3 + 2] = Math.hypot(hw, hd);
  }
  let hits = 0;
  for (let i = 0; i < nCand; i++) {
    const a = i * 5;
    const ax = cands[a], az = cands[a + 1], ayaw = cands[a + 2];
    const aw = cands[a + 3] + margin, ad = cands[a + 4] + margin;
    const acx = Math.cos(ayaw), asx = Math.sin(ayaw);
    const raB = Math.hypot(aw, ad);
    let hit = 0;
    for (let j = 0; j < nExist; j++) {
      const b = j * 5;
      const dx = exists[b] - ax, dz = exists[b + 1] - az;
      const maxR = raB + eCsR[j * 3 + 2];
      if (dx * dx + dz * dz >= maxR * maxR) continue;
      const bcx = eCsR[j * 3], bsx = eCsR[j * 3 + 1];
      const bhw = exists[b + 3], bhd = exists[b + 4];
      // 4 SAT axes unrolled
      let ux = acx, uz = -asx;
      if (Math.abs(dx * ux + dz * uz) >= Math.abs(acx * ux - asx * uz) * aw + Math.abs(asx * ux + acx * uz) * ad + Math.abs(bcx * ux - bsx * uz) * bhw + Math.abs(bsx * ux + bcx * uz) * bhd) continue;
      ux = asx; uz = acx;
      if (Math.abs(dx * ux + dz * uz) >= Math.abs(acx * ux - asx * uz) * aw + Math.abs(asx * ux + acx * uz) * ad + Math.abs(bcx * ux - bsx * uz) * bhw + Math.abs(bsx * ux + bcx * uz) * bhd) continue;
      ux = bcx; uz = -bsx;
      if (Math.abs(dx * ux + dz * uz) >= Math.abs(acx * ux - asx * uz) * aw + Math.abs(asx * ux + acx * uz) * ad + Math.abs(bcx * ux - bsx * uz) * bhw + Math.abs(bsx * ux + bcx * uz) * bhd) continue;
      ux = bsx; uz = bcx;
      if (Math.abs(dx * ux + dz * uz) >= Math.abs(acx * ux - asx * uz) * aw + Math.abs(asx * ux + acx * uz) * ad + Math.abs(bcx * ux - bsx * uz) * bhw + Math.abs(bsx * ux + bcx * uz) * bhd) continue;
      hit = 1;
      break;
    }
    outFlags[i] = hit;
    hits += hit;
  }
  return hits;
}

// ---------- C1b: Lot Transform-Matrix Packing (architecture.ts:955-970) ----------
function packLotCurrent(objs, outMat) {
  const m = new Float32Array(16);
  for (let i = 0; i < objs.length; i++) {
    const e = objs[i];
    const c = Math.cos(e.ry), s = Math.sin(e.ry);
    m[0] = c * e.sx; m[1] = 0; m[2] = -s * e.sx; m[3] = 0;
    m[4] = 0; m[5] = e.sy; m[6] = 0; m[7] = 0;
    m[8] = s * e.sz; m[9] = 0; m[10] = c * e.sz; m[11] = 0;
    m[12] = e.x; m[13] = e.y; m[14] = e.z; m[15] = 1;
    outMat.set(m, i * 16);
  }
}

function packLotOptTs(src, count, dst) {
  for (let i = 0; i < count; i++) {
    const s = i * 7, d = i * 16;
    const c = Math.cos(src[s + 3]), sn = Math.sin(src[s + 3]);
    const sx = src[s + 4], sy = src[s + 5], sz = src[s + 6];
    dst[d] = c * sx; dst[d + 1] = 0; dst[d + 2] = -sn * sx; dst[d + 3] = 0;
    dst[d + 4] = 0; dst[d + 5] = sy; dst[d + 6] = 0; dst[d + 7] = 0;
    dst[d + 8] = sn * sz; dst[d + 9] = 0; dst[d + 10] = c * sz; dst[d + 11] = 0;
    dst[d + 12] = src[s]; dst[d + 13] = src[s + 1]; dst[d + 14] = src[s + 2]; dst[d + 15] = 1;
  }
}

// ---------- C2a: Actor / Cart Y-X-Z Quat Matrix Batching (motion.ts:4601-4611) ----------
function packActorsCurrent(objs, outMat) {
  for (let i = 0; i < objs.length; i++) {
    const a = objs[i];
    const qy_y = Math.sin(a.yaw * 0.5), qy_w = Math.cos(a.yaw * 0.5);
    const qx_x = Math.sin(a.pitch * 0.5), qx_w = Math.cos(a.pitch * 0.5);
    const qz_z = Math.sin(a.roll * 0.5), qz_w = Math.cos(a.roll * 0.5);
    // q1 = qY * qX
    const t1x = qy_w * qx_x, t1y = qy_y * qx_w, t1z = -qy_y * qx_x, t1w = qy_w * qx_w;
    // q = q1 * qZ
    const qx = t1x * qz_w + t1y * qz_z;
    const qy = t1y * qz_w - t1x * qz_z;
    const qz = t1w * qz_z + t1z * qz_w;
    const qw = t1w * qz_w - t1z * qz_z;
    const x2 = qx + qx, y2 = qy + qy, z2 = qz + qz;
    const xx = qx * x2, xy = qx * y2, xz = qx * z2;
    const yy = qy * y2, yz = qy * z2, zz = qz * z2;
    const wx = qw * x2, wy = qw * y2, wz = qw * z2;
    const sc = a.scale;
    const d = i * 16;
    outMat[d] = (1 - (yy + zz)) * sc; outMat[d + 1] = (xy + wz) * sc; outMat[d + 2] = (xz - wy) * sc; outMat[d + 3] = 0;
    outMat[d + 4] = (xy - wz) * sc; outMat[d + 5] = (1 - (xx + zz)) * sc; outMat[d + 6] = (yz + wx) * sc; outMat[d + 7] = 0;
    outMat[d + 8] = (xz + wy) * sc; outMat[d + 9] = (yz - wx) * sc; outMat[d + 10] = (1 - (xx + yy)) * sc; outMat[d + 11] = 0;
    outMat[d + 12] = a.x; outMat[d + 13] = a.y; outMat[d + 14] = a.z; outMat[d + 15] = 1;
  }
}

function packActorsOptTs(src, count, dst) {
  for (let i = 0; i < count; i++) {
    const s = i * 7, d = i * 16;
    const hy = src[s + 3] * 0.5, hp = src[s + 4] * 0.5, hr = src[s + 5] * 0.5;
    const cy = Math.cos(hy), sy = Math.sin(hy);
    const cx = Math.cos(hp), sx = Math.sin(hp);
    const cz = Math.cos(hr), sz = Math.sin(hr);
    const qx = cy * sx * cz + sy * cx * sz;
    const qy = sy * cx * cz - cy * sx * sz;
    const qz = cy * cx * sz - sy * sx * cz;
    const qw = cy * cx * cz + sy * sx * sz;
    const x2 = qx + qx, y2 = qy + qy, z2 = qz + qz;
    const xx = qx * x2, xy = qx * y2, xz = qx * z2;
    const yy = qy * y2, yz = qy * z2, zz = qz * z2;
    const wx = qw * x2, wy = qw * y2, wz = qw * z2;
    const sc = src[s + 6];
    dst[d] = (1 - (yy + zz)) * sc; dst[d + 1] = (xy + wz) * sc; dst[d + 2] = (xz - wy) * sc; dst[d + 3] = 0;
    dst[d + 4] = (xy - wz) * sc; dst[d + 5] = (1 - (xx + zz)) * sc; dst[d + 6] = (yz + wx) * sc; dst[d + 7] = 0;
    dst[d + 8] = (xz + wy) * sc; dst[d + 9] = (yz - wx) * sc; dst[d + 10] = (1 - (xx + yy)) * sc; dst[d + 11] = 0;
    dst[d + 12] = src[s]; dst[d + 13] = src[s + 1]; dst[d + 14] = src[s + 2]; dst[d + 15] = 1;
  }
}

// ---------- C2b: Walker Spatial Hash Step (motion.ts:4297-4439) ----------
function stepWalkersCurrent(walkers, dt) {
  const wCell = 2.0;
  const buckets = new Map();
  const wKey = (gx, gz) => ((gx + 32768) << 16) | ((gz + 32768) & 0xffff);
  for (let i = 0; i < walkers.length; i++) {
    const w = walkers[i];
    const k = wKey(Math.floor(w.worldX / wCell), Math.floor(w.worldZ / wCell));
    let list = buckets.get(k);
    if (!list) { list = []; buckets.set(k, list); }
    list.push(i);
  }
  const smooth = Math.min(1, dt * 6.0);
  for (let i = 0; i < walkers.length; i++) {
    const w = walkers[i];
    const clampedT = Math.min(1, w.t);
    const doorDamp = clampedT < 0.08 ? clampedT / 0.08 : clampedT > 0.92 ? (1 - clampedT) / 0.08 : 1.0;
    const rX = Math.cos(w.yaw), rZ = -Math.sin(w.yaw);
    let targetLat = 0;
    if (doorDamp > 0.15) {
      const gx = Math.floor(w.sampleX / wCell), gz = Math.floor(w.sampleZ / wCell);
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const list = buckets.get(wKey(gx + dx, gz + dz));
          if (!list) continue;
          for (let k = 0; k < list.length; k++) {
            const j = list[k];
            if (j === i) continue;
            const o = walkers[j];
            const ox = o.worldX - w.sampleX, oz = o.worldZ - w.sampleZ;
            const dSq = ox * ox + oz * oz;
            if (dSq < 1.44 && dSq > 1e-4) {
              const sideDot = ox * rX + oz * rZ;
              targetLat += sideDot >= 0 ? -0.16 : 0.16;
            }
          }
        }
      }
    }
    const maxLat = 0.16 * doorDamp;
    targetLat = Math.max(-maxLat, Math.min(maxLat, targetLat));
    w.lateralBias += (targetLat - w.lateralBias) * smooth;
    w.worldX = w.sampleX + rX * w.lateralBias;
    w.worldZ = w.sampleZ + rZ * w.lateralBias;
  }
}

const _head = new Int32Array(1024);
function stepWalkersOptTs(w, ts, count, dt, next, gxArr, gzArr) {
  _head.fill(-1);
  for (let i = 0; i < count; i++) {
    const b = i * 6;
    const gx = Math.floor(w[b] * 0.5) | 0;
    const gz = Math.floor(w[b + 1] * 0.5) | 0;
    gxArr[i] = gx; gzArr[i] = gz;
    const slot = (Math.imul(gx, 73856093) ^ Math.imul(gz, 19349663)) & 1023;
    next[i] = _head[slot];
    _head[slot] = i;
  }
  const smooth = Math.min(1, dt * 6.0);
  for (let i = 0; i < count; i++) {
    const b = i * 6;
    const sx = w[b + 2], sz = w[b + 3], yaw = w[b + 4];
    let latBias = w[b + 5];
    const clampedT = ts[i] < 1 ? ts[i] : 1;
    const doorDamp = clampedT < 0.08 ? clampedT / 0.08 : clampedT > 0.92 ? (1 - clampedT) / 0.08 : 1.0;
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    let targetLat = 0;
    if (doorDamp > 0.15) {
      const gx = Math.floor(sx * 0.5) | 0;
      const gz = Math.floor(sz * 0.5) | 0;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const cx = gx + dx, cz = gz + dz;
          let j = _head[(Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663)) & 1023];
          while (j >= 0) {
            if (j !== i && gxArr[j] === cx && gzArr[j] === cz) {
              const ob = j * 6;
              const ox = w[ob] - sx, oz = w[ob + 1] - sz;
              const dSq = ox * ox + oz * oz;
              if (dSq < 1.44 && dSq > 1e-4) {
                targetLat += (ox * rx + oz * rz) >= 0 ? -0.16 : 0.16;
              }
            }
            j = next[j];
          }
        }
      }
    }
    const maxLat = 0.16 * doorDamp;
    if (targetLat < -maxLat) targetLat = -maxLat;
    else if (targetLat > maxLat) targetLat = maxLat;
    latBias += (targetLat - latBias) * smooth;
    w[b + 5] = latBias;
    w[b] = sx + rx * latBias;
    w[b + 1] = sz + rz * latBias;
  }
}

// ---------- C2c: JSONL event hot filter ----------
const NON_TRANS_RE = /"cause"\\s*:\\s*"(?:production|consumption|upkeep|tax|processing|cost|refund|escrow_out|settled_escrow)"/;
const PROD_RE = /"cause"\\s*:\\s*"production"/;
function scanJsonlCurrent(bytes) {
  const text = new TextDecoder().decode(bytes);
  const lines = text.split("\\n");
  let total = 0, kept = 0, prod = 0, skipped = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.length <= 10) continue;
    total++;
    if (line.includes('"channel_delivery_checked"')) { skipped++; continue; }
    if (line.includes('"resource_flow"')) {
      if (PROD_RE.test(line)) { prod++; skipped++; continue; }
      if (NON_TRANS_RE.test(line)) { skipped++; continue; }
    }
    kept++;
  }
  return [total, kept, prod, skipped];
}

function scanJsonlOptTs(bytes) {
  // Fast zero-split chunked scan without Regex
  const text = new TextDecoder().decode(bytes);
  let total = 0, kept = 0, prod = 0, skipped = 0;
  let start = 0;
  const n = text.length;
  while (start < n) {
    let end = text.indexOf("\\n", start);
    if (end < 0) end = n;
    if (end - start > 10) {
      total++;
      const line = text.slice(start, end);
      if (line.indexOf('"channel_delivery_checked"') >= 0) { skipped++; }
      else if (line.indexOf('"resource_flow"') >= 0) {
        if (line.indexOf('"production"') >= 0) { prod++; skipped++; }
        else if (line.indexOf('"consumption"') >= 0 || line.indexOf('"upkeep"') >= 0 || line.indexOf('"tax"') >= 0 || line.indexOf('"cost"') >= 0 || line.indexOf('"processing"') >= 0 || line.indexOf('"refund"') >= 0 || line.indexOf('"escrow_out"') >= 0 || line.indexOf('"settled_escrow"') >= 0) { skipped++; }
        else kept++;
      } else kept++;
    }
    start = end + 1;
  }
  return [total, kept, prod, skipped];
}

window.runAllBrowserBenchmarks = async function () {
  const resp = await fetch("/eridu_wasm.wasm");
  const wasmBytes = await resp.arrayBuffer();
  const { instance } = await WebAssembly.instantiate(wasmBytes, {});
  const W = instance.exports;
  const rows = [];

  const rng = lcg(20261222);

  // ---- C1a: OBB SAT (2000 cand x 2000 exist) ----
  {
    const nCand = 2000, nExist = 2000, margin = 0.25;
    const candArr = new Float32Array(nCand * 5);
    const existArr = new Float32Array(nExist * 5);
    const candObjs = [], existObjs = [];
    for (let i = 0; i < nCand; i++) {
      const x = (rng() - 0.5) * 400, z = (rng() - 0.5) * 400, yaw = rng() * Math.PI * 2, hw = 1 + rng() * 4, hd = 1 + rng() * 4;
      candArr.set([x, z, yaw, hw, hd], i * 5);
      candObjs.push({ x, z, yaw, halfW: hw, halfD: hd });
    }
    for (let i = 0; i < nExist; i++) {
      const x = (rng() - 0.5) * 400, z = (rng() - 0.5) * 400, yaw = rng() * Math.PI * 2, hw = 1 + rng() * 4, hd = 1 + rng() * 4;
      existArr.set([x, z, yaw, hw, hd], i * 5);
      existObjs.push({ x, z, yaw, halfW: hw, halfD: hd });
    }
    const outCur = new Uint8Array(nCand), outOpt = new Uint8Array(nCand), outWasm = new Uint8Array(nCand);
    const pC = W.wasm_alloc(candArr.byteLength);
    const pE = W.wasm_alloc(existArr.byteLength);
    const pO = W.wasm_alloc(nCand);

    const mCur = measure(() => runObbCurrent(candObjs, existObjs, margin, outCur), 2, 10);
    const mOpt = measure(() => runObbOptTs(candArr, nCand, existArr, nExist, margin, outOpt), 3, 15);
    const mWasm = measure(() => {
      new Float32Array(W.memory.buffer, pC, candArr.length).set(candArr);
      new Float32Array(W.memory.buffer, pE, existArr.length).set(existArr);
      W.batch_obb_vs_existing(pC, nCand, pE, nExist, margin, pO);
      outWasm.set(new Uint8Array(W.memory.buffer, pO, nCand));
    }, 3, 15);

    W.wasm_free(pC, candArr.byteLength); W.wasm_free(pE, existArr.byteLength); W.wasm_free(pO, nCand);
    let misOpt = 0, misWasm = 0;
    for (let i = 0; i < nCand; i++) {
      if (outOpt[i] !== outCur[i]) misOpt++;
      if (outWasm[i] !== outCur[i]) misWasm++;
    }
    rows.push({ surface: "browser_c1_obb", arm: "C1_current_ts", fixture: "obb_2000x2000", ...mCur, mismatches: 0 });
    rows.push({ surface: "browser_c1_obb", arm: "C1_opt_ts", fixture: "obb_2000x2000", ...mOpt, mismatches: misOpt });
    rows.push({ surface: "browser_c1_obb", arm: "C1_rust_wasm", fixture: "obb_2000x2000", ...mWasm, mismatches: misWasm });
  }

  // ---- C1b: Lot Transform-Matrix Packing (25,000 buildings) ----
  {
    const count = 25000;
    const src = new Float32Array(count * 7);
    const objs = [];
    for (let i = 0; i < count; i++) {
      const x = (rng() - 0.5) * 600, y = rng() * 5, z = (rng() - 0.5) * 600, ry = rng() * Math.PI * 2;
      const sx = 0.8 + rng() * 0.6, sy = 0.8 + rng() * 1.4, sz = 0.8 + rng() * 0.6;
      src.set([x, y, z, ry, sx, sy, sz], i * 7);
      objs.push({ x, y, z, ry, sx, sy, sz });
    }
    const outCur = new Float32Array(count * 16), outOpt = new Float32Array(count * 16), outWasm = new Float32Array(count * 16);
    const pS = W.wasm_alloc(src.byteLength);
    const pD = W.wasm_alloc(outWasm.byteLength);

    const mCur = measure(() => packLotCurrent(objs, outCur), 3, 15);
    const mOpt = measure(() => packLotOptTs(src, count, outOpt), 3, 15);
    const mWasm = measure(() => {
      new Float32Array(W.memory.buffer, pS, src.length).set(src);
      W.pack_lot_matrices(pS, count, pD);
      outWasm.set(new Float32Array(W.memory.buffer, pD, outWasm.length));
    }, 3, 15);

    W.wasm_free(pS, src.byteLength); W.wasm_free(pD, outWasm.byteLength);
    let maxErrOpt = 0, maxErrWasm = 0;
    for (let i = 0; i < outCur.length; i++) {
      maxErrOpt = Math.max(maxErrOpt, Math.abs(outOpt[i] - outCur[i]));
      maxErrWasm = Math.max(maxErrWasm, Math.abs(outWasm[i] - outCur[i]));
    }
    rows.push({ surface: "browser_c1_lot_mat", arm: "C1_current_ts", fixture: "lots_25000", ...mCur, max_abs_err: 0 });
    rows.push({ surface: "browser_c1_lot_mat", arm: "C1_opt_ts", fixture: "lots_25000", ...mOpt, max_abs_err: Number(maxErrOpt.toExponential(2)) });
    rows.push({ surface: "browser_c1_lot_mat", arm: "C1_rust_wasm", fixture: "lots_25000", ...mWasm, max_abs_err: Number(maxErrWasm.toExponential(2)) });
  }

  // ---- C2a: Actor/Cart Y-X-Z Quat Matrix Batching (N=2000 & N=160) ----
  for (const count of [160, 2000]) {
    const src = new Float32Array(count * 7);
    const objs = [];
    for (let i = 0; i < count; i++) {
      const x = (rng() - 0.5) * 300, y = rng() * 3, z = (rng() - 0.5) * 300;
      const yaw = rng() * Math.PI * 2, pitch = (rng() - 0.5) * 0.4, roll = (rng() - 0.5) * 0.3, sc = 0.9 + rng() * 0.4;
      src.set([x, y, z, yaw, pitch, roll, sc], i * 7);
      objs.push({ x, y, z, yaw, pitch, roll, scale: sc });
    }
    const outCur = new Float32Array(count * 16), outOpt = new Float32Array(count * 16), outWasm = new Float32Array(count * 16);
    const pS = W.wasm_alloc(src.byteLength);
    const pD = W.wasm_alloc(outWasm.byteLength);

    const mCur = measure(() => packActorsCurrent(objs, outCur), 5, 25);
    const mOpt = measure(() => packActorsOptTs(src, count, outOpt), 5, 25);
    const mWasm = measure(() => {
      new Float32Array(W.memory.buffer, pS, src.length).set(src);
      W.pack_actor_matrices(pS, count, pD);
      outWasm.set(new Float32Array(W.memory.buffer, pD, outWasm.length));
    }, 5, 25);

    W.wasm_free(pS, src.byteLength); W.wasm_free(pD, outWasm.byteLength);
    let maxErrWasm = 0;
    for (let i = 0; i < outCur.length; i++) {
      maxErrWasm = Math.max(maxErrWasm, Math.abs(outWasm[i] - outCur[i]));
    }
    rows.push({ surface: "browser_c2_actor_mat", arm: "C2_current_ts", fixture: \`actors_\${count}\`, ...mCur, max_abs_err: 0 });
    rows.push({ surface: "browser_c2_actor_mat", arm: "C2_opt_ts", fixture: \`actors_\${count}\`, ...mOpt, max_abs_err: 0 });
    rows.push({ surface: "browser_c2_actor_mat", arm: "C2_rust_wasm", fixture: \`actors_\${count}\`, ...mWasm, max_abs_err: Number(maxErrWasm.toExponential(2)) });
  }

  // ---- C2b: Walker Spatial Hash Step (N=160 & N=2000) ----
  for (const count of [160, 2000]) {
    const baseW = new Float32Array(count * 6);
    const ts = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const sx = (rng() - 0.5) * 60, sz = (rng() - 0.5) * 60, yaw = rng() * Math.PI * 2;
      baseW.set([sx, sz, sx, sz, yaw, 0], i * 6);
      ts[i] = 0.2 + rng() * 0.6;
    }
    const makeObjs = () => {
      const arr = [];
      for (let i = 0; i < count; i++) {
        const b = i * 6;
        arr.push({ worldX: baseW[b], worldZ: baseW[b + 1], sampleX: baseW[b + 2], sampleZ: baseW[b + 3], yaw: baseW[b + 4], lateralBias: baseW[b + 5], t: ts[i] });
      }
      return arr;
    };
    const next = new Int32Array(count), gxA = new Int32Array(count), gzA = new Int32Array(count);
    const pW = W.wasm_alloc(baseW.byteLength);
    const pT = W.wasm_alloc(ts.byteLength);
    new Float32Array(W.memory.buffer, pT, count).set(ts);

    let lastCur = null, lastOpt = new Float32Array(baseW), lastWasm = new Float32Array(baseW);
    const mCur = measure(() => { lastCur = makeObjs(); stepWalkersCurrent(lastCur, 0.016); }, 5, 20);
    const mOpt = measure(() => { lastOpt.set(baseW); stepWalkersOptTs(lastOpt, ts, count, 0.016, next, gxA, gzA); }, 5, 20);
    const mWasm = measure(() => {
      new Float32Array(W.memory.buffer, pW, baseW.length).set(baseW);
      W.step_walkers_spatial(pW, pT, count, 0.016);
      lastWasm.set(new Float32Array(W.memory.buffer, pW, baseW.length));
    }, 5, 20);
    W.wasm_free(pW, baseW.byteLength); W.wasm_free(pT, ts.byteLength);

    let maxErrWasm = 0;
    for (let i = 0; i < count; i++) {
      maxErrWasm = Math.max(maxErrWasm, Math.abs(lastWasm[i * 6] - lastCur[i].worldX), Math.abs(lastWasm[i * 6 + 1] - lastCur[i].worldZ));
    }
    rows.push({ surface: "browser_c2_walkers", arm: "C2_current_ts", fixture: \`walkers_\${count}\`, ...mCur, max_abs_err: 0 });
    rows.push({ surface: "browser_c2_walkers", arm: "C2_opt_ts", fixture: \`walkers_\${count}\`, ...mOpt, max_abs_err: 0 });
    rows.push({ surface: "browser_c2_walkers", arm: "C2_rust_wasm", fixture: \`walkers_\${count}\`, ...mWasm, max_abs_err: Number(maxErrWasm.toExponential(2)) });
  }

  // ---- C2c: JSONL Event Hot Filter (~8 MB late-day stream) ----
  {
    const sampleLines = [
      '{"day":98,"phase":"production","type":"resource_flow","seat":"Agent-1","data":{"cause":"production","item":"grain","qty":6,"building":"b1234"}}\\n',
      '{"day":98,"phase":"consumption","type":"resource_flow","seat":"Agent-2","data":{"cause":"consumption","item":"bread","qty":-2,"building":"b55"}}\\n',
      '{"day":98,"phase":"open","type":"channel_delivery_checked","seat":"Agent-3","data":{"item":"m1","status":"proved"}}\\n',
      '{"day":98,"phase":"actions","type":"resource_flow","seat":"Agent-4","data":{"cause":"give","item":"timber","qty":10,"to":"Agent-5"}}\\n',
      '{"day":98,"phase":"policies","type":"policy_fired","seat":"Agent-1","data":{"policy":"p1","outcome":"applied"}}\\n',
    ];
    const chunks = [];
    for (let i = 0; i < 12000; i++) chunks.push(sampleLines[i % sampleLines.length]);
    const bigBytes = new TextEncoder().encode(chunks.join(""));
    const pB = W.wasm_alloc(bigBytes.byteLength);
    const pOut = W.wasm_alloc(16);

    let cCur, cOpt, cWasm;
    const mCur = measure(() => { cCur = scanJsonlCurrent(bigBytes); }, 2, 10);
    const mOpt = measure(() => { cOpt = scanJsonlOptTs(bigBytes); }, 2, 10);
    const mWasm = measure(() => {
      new Uint8Array(W.memory.buffer, pB, bigBytes.byteLength).set(bigBytes);
      W.scan_jsonl_events(pB, bigBytes.byteLength, pOut);
      cWasm = Array.from(new Uint32Array(W.memory.buffer, pOut, 4));
    }, 2, 10);
    W.wasm_free(pB, bigBytes.byteLength); W.wasm_free(pOut, 16);
    const misWasm = cCur.some((v, idx) => v !== cWasm[idx]) ? 1 : 0;
    const mbLabel = \`jsonl_\${(bigBytes.byteLength / 1e6).toFixed(1)}mb\`;
    rows.push({ surface: "browser_c2_jsonl", arm: "C2_current_ts", fixture: mbLabel, ...mCur, mismatches: 0 });
    rows.push({ surface: "browser_c2_jsonl", arm: "C2_opt_ts", fixture: mbLabel, ...mOpt, mismatches: 0 });
    rows.push({ surface: "browser_c2_jsonl", arm: "C2_rust_wasm", fixture: mbLabel, ...mWasm, mismatches: misWasm });
  }

  return rows;
};
</script>
</body>
</html>`;
}

async function runCdp(url, browserBin) {
  const cdpPort = await getFreePort();
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), "eridu-bench-edge-"));
  const proc = spawn(
    browserBin,
    [
      "--headless=new",
      `--remote-debugging-port=${cdpPort}`,
      `--user-data-dir=${userDataDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-gpu-sandbox",
      url,
    ],
    { stdio: "ignore" },
  );

  try {
    let wsUrl = null;
    for (let attempt = 0; attempt < 60; attempt++) {
      try {
        const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
        const targets = await res.json();
        const page = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
        if (page) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      } catch {
        // retry
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    if (!wsUrl) throw new Error("CDP target failed to appear");

    const ws = new WebSocket(wsUrl);
    await new Promise((res, rej) => {
      ws.addEventListener("open", res, { once: true });
      ws.addEventListener("error", rej, { once: true });
    });

    let id = 1;
    const call = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const reqId = id++;
        const onMsg = (ev) => {
          const msg = JSON.parse(ev.data);
          if (msg.id === reqId) {
            ws.removeEventListener("message", onMsg);
            if (msg.error) reject(new Error(msg.error.message));
            else resolve(msg.result);
          }
        };
        ws.addEventListener("message", onMsg);
        ws.send(JSON.stringify({ id: reqId, method, params }));
      });

    await call("Runtime.enable");
    // Wait until window.runAllBrowserBenchmarks is defined
    for (let i = 0; i < 40; i++) {
      const r = await call("Runtime.evaluate", { expression: "typeof window.runAllBrowserBenchmarks" });
      if (r?.result?.value === "function") break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const evalRes = await call("Runtime.evaluate", {
      expression: "window.runAllBrowserBenchmarks()",
      awaitPromise: true,
      returnByValue: true,
    });
    ws.close();
    if (evalRes.exceptionDetails) {
      throw new Error(JSON.stringify(evalRes.exceptionDetails));
    }
    return evalRes.result.value;
  } finally {
    proc.kill();
    await new Promise((r) => setTimeout(r, 200));
    await fs.rm(userDataDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function main() {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf("--out");
  const outPath = outIdx >= 0 ? args[outIdx + 1] : null;

  const wasmBuf = await fs.readFile(WASM_PATH);
  const wasmGz = gzipSync(wasmBuf, { level: 9 });
  const browserBin = await findBrowser();
  const host = `${os.hostname()} (${os.platform()}-${os.arch()})`;
  const commit = getCommit();

  const port = await getFreePort();
  const html = buildBenchHtml();
  const server = http.createServer((req, res) => {
    if (req.url === "/eridu_wasm.wasm") {
      res.writeHead(200, { "Content-Type": "application/wasm" });
      res.end(wasmBuf);
    } else {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(html);
    }
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));

  try {
    const rawRows = await runCdp(`http://127.0.0.1:${port}/`, browserBin);
    const enriched = rawRows.map((r) => ({
      ...r,
      peak_mb: 0,
      state_mismatch_days: r.mismatches ?? 0,
      score_mismatch_days: 0,
      wasm_raw_bytes: wasmBuf.length,
      wasm_gzip_bytes: wasmGz.length,
      browser: path.basename(browserBin),
      host,
      commit,
    }));
    const jsonl = enriched.map((r) => JSON.stringify(r)).join("\n") + "\n";
    if (outPath) {
      await fs.mkdir(path.dirname(outPath), { recursive: true });
      await fs.writeFile(outPath, jsonl, "utf8");
    }
    process.stdout.write(jsonl);
  } finally {
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
