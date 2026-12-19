/**
 * ERiDU Persistent Browser Game Cache (L2 IndexedDB + Cache Telemetry)
 *
 * Stores compiled `ResearchDayFrame` objects persistently across tab reloads and sessions,
 * keyed by `(schemaVersion, sourceId, runVersionKey, day)` so any unchanged recorded day hits
 * cache in ~2-5ms without re-streaming 54 MB JSONL logs or re-walking policy ASTs.
 * Automatically invalidates when a run's `fingerprint` / `committed_days` / `mtime` changes.
 */

import type { ResearchDayFrame } from "./types";

export const GAME_CACHE_SCHEMA_VERSION = 6;
const DB_NAME = "eridu-game-cache";
const STORE_NAME = "day_frames";
const MAX_STORED_FRAMES = 450;

export interface GameCacheStats {
  l3MemoryHits: number;
  l2IndexedDbHits: number;
  l1ServerHits: number;
  coldComputes: number;
  writes: number;
}

const stats: GameCacheStats = {
  l3MemoryHits: 0,
  l2IndexedDbHits: 0,
  l1ServerHits: 0,
  coldComputes: 0,
  writes: 0,
};

interface CachedFrameRecord {
  key: string;
  touchedAt: number;
  frame: ResearchDayFrame;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function hasIndexedDb(): boolean {
  return typeof indexedDB !== "undefined" && indexedDB !== null;
}

function openCacheDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: "key" });
          store.createIndex("touchedAt", "touchedAt", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

export function buildFrameCacheKey(sourceId: string, versionTag: string, day: number): string {
  return `v${GAME_CACHE_SCHEMA_VERSION}|${sourceId}|${versionTag}|${Math.round(day)}`;
}

export async function readPersistedDayFrame(key: string): Promise<ResearchDayFrame | null> {
  const db = await openCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const rec = req.result as CachedFrameRecord | undefined;
        if (rec && rec.frame && typeof rec.frame.day === "number") {
          stats.l2IndexedDbHits++;
          resolve(rec.frame);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

let writesSincePrune = 0;

export async function writePersistedDayFrame(key: string, frame: ResearchDayFrame): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const record: CachedFrameRecord = { key, touchedAt: Date.now(), frame };
      store.put(record);
      tx.oncomplete = () => {
        stats.writes++;
        resolve();
      };
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
  writesSincePrune++;
  if (writesSincePrune >= 25) {
    writesSincePrune = 0;
    void prunePersistedFrames(db);
  }
}

/**
 * Sprint 6 (F7): Defer IndexedDB frame persistence to browser idle time so structured-clone
 * serialization never competes with `setFrame`, shader compile, or arrival reveal.
 */
export function writePersistedDayFrameIdle(key: string, frame: ResearchDayFrame): void {
  const run = () => {
    void writePersistedDayFrame(key, frame);
  };
  if (typeof window !== "undefined") {
    const ric = (window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
    }).requestIdleCallback;
    if (typeof ric === "function") {
      ric(run, { timeout: 2500 });
      return;
    }
  }
  setTimeout(run, 400);
}

async function prunePersistedFrames(db: IDBDatabase): Promise<void> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const countReq = store.count();
      countReq.onsuccess = () => {
        const excess = countReq.result - MAX_STORED_FRAMES;
        if (excess <= 0) {
          resolve();
          return;
        }
        const idx = store.index("touchedAt");
        let deleted = 0;
        const curReq = idx.openCursor();
        curReq.onsuccess = () => {
          const cur = curReq.result;
          if (!cur || deleted >= excess) {
            resolve();
            return;
          }
          cur.delete();
          deleted++;
          cur.continue();
        };
        curReq.onerror = () => resolve();
      };
      countReq.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function deletePersistedFramesByPrefix(prefix?: string): Promise<void> {
  const db = await openCacheDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      if (!prefix) {
        store.clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        return;
      }
      const curReq = store.openCursor();
      curReq.onsuccess = () => {
        const cur = curReq.result;
        if (!cur) return;
        const k = String(cur.key ?? "");
        if (k.includes(prefix)) cur.delete();
        cur.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function recordMemoryCacheHit(): void {
  stats.l3MemoryHits++;
}

export function recordServerCacheHit(): void {
  stats.l1ServerHits++;
}

export function recordColdCompute(): void {
  stats.coldComputes++;
}

export function getGameCacheStats(): GameCacheStats {
  return { ...stats };
}
