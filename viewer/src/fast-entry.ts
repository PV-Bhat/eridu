/**
 * Zero-dependency fast-entry descriptor table, resolver, and shared packet-fetch cache.
 * Allows `viewer-boot.ts` to launch the exact opening-day JSON packet concurrently with
 * renderer JS — and share that in-flight Promise directly with `run-adapter.ts` — while
 * skipping `/runs.json`, `/cities/registry.json`, and `/api/capabilities` on direct worlds.
 */

export interface OpeningEntryDef {
  readonly day: number;
  readonly packetUrl: string;
  readonly packUrl: string;
}

export interface FastEntryTarget {
  readonly sourceId: string;
  readonly runName: string;
  readonly day: number;
  readonly packetUrl: string;
  readonly packUrl: string;
}

export const FAST_ENTRY_DEFAULT_RUN = "astra63-castle-n20-01";

/** Exact-day EntryPacketV1 packets baked by `scripts/bake-opening-packets.mjs`, keyed by `runName` then `day`. */
export const OPENING_PACKETS_BY_RUN_DAY: Readonly<Record<string, Readonly<Record<number, OpeningEntryDef>>>> = {
  "astra63-castle-n20-01": {
    100: { day: 100, packetUrl: "/runs/opening/astra63-castle-n20-01/day-100.json", packUrl: "/runs/packs/astra63-castle-n20-01.epack" },
  },
  "astra-castle-n20-01": {
    100: { day: 100, packetUrl: "/runs/opening/astra-castle-n20-01/day-100.json", packUrl: "/packs/astra-castle-n20-01.epack" },
    7: { day: 7, packetUrl: "/runs/opening/astra-castle-n20-01/day-7.json", packUrl: "/packs/astra-castle-n20-01.epack" },
  },
  "astra-castle-n20-02": {
    100: { day: 100, packetUrl: "/runs/opening/astra-castle-n20-02/day-100.json", packUrl: "/packs/astra-castle-n20-02.epack" },
    45: { day: 45, packetUrl: "/runs/opening/astra-castle-n20-02/day-45.json", packUrl: "/packs/astra-castle-n20-02.epack" },
    13: { day: 13, packetUrl: "/runs/opening/astra-castle-n20-02/day-13.json", packUrl: "/packs/astra-castle-n20-02.epack" },
  },
  "opus56-castle-n20-01": {
    100: { day: 100, packetUrl: "/runs/opening/opus56-castle-n20-01/day-100.json", packUrl: "/runs/packs/opus56-castle-n20-01.epack" },
  },
  "sol-castle-n20-01": {
    100: { day: 100, packetUrl: "/runs/opening/sol-castle-n20-01/day-100.json", packUrl: "/packs/sol-castle-n20-01.epack" },
  },
  "helium-castle-n20-01": {
    100: { day: 100, packetUrl: "/runs/opening/helium-castle-n20-01/day-100.json", packUrl: "/runs/packs/helium-castle-n20-01.epack" },
  },
  "gov-opus56-c2-s1": {
    40: { day: 40, packetUrl: "/runs/opening/gov-opus56-c2-s1/day-40.json", packUrl: "/runs/packs/gov-opus56-c2-s1.epack" },
  },
  "gov-sonnet56-c3-s1": {
    15: { day: 15, packetUrl: "/runs/opening/gov-sonnet56-c3-s1/day-15.json", packUrl: "/runs/packs/gov-sonnet56-c3-s1.epack" },
  },
  "opus-castle-n20-01": {
    100: { day: 100, packetUrl: "/runs/opening/opus-castle-n20-01/day-100.json", packUrl: "/packs/opus-castle-n20-01.epack" },
  },
  "gov-opus56-c0-s1": {
    40: { day: 40, packetUrl: "/runs/opening/gov-opus56-c0-s1/day-40.json", packUrl: "/runs/packs/gov-opus56-c0-s1.epack" },
  },
  "gov-sonnet56-c1-s1": {
    15: { day: 15, packetUrl: "/runs/opening/gov-sonnet56-c1-s1/day-15.json", packUrl: "/runs/packs/gov-sonnet56-c1-s1.epack" },
  },
};

export function lookupOpeningPacket(sourceIdOrRun: string, day: number): OpeningEntryDef | null {
  const runName = /^runs\/([^/]+)\/export$/.exec(sourceIdOrRun)?.[1] ?? sourceIdOrRun;
  const byDay = OPENING_PACKETS_BY_RUN_DAY[runName];
  if (!byDay) return null;
  return byDay[Math.round(day)] ?? null;
}

/**
 * Synchronous fast-entry resolver (zero DOM/network deps):
 * Returns target ONLY for eligible completed static runs at their baked opening day (default D100).
 * Keeps Research, Watch, Swarm, community cities, gallery, classic, cinema & historical links on normal paths.
 */
export function resolveFastEntry(search = typeof location !== "undefined" ? location.search : ""): FastEntryTarget | null {
  try {
    const q = new URLSearchParams(search);
    if ((q.get("mode") ?? "").toLowerCase() === "research") return null;
    if (["ep", "game", "gallery", "classic", "cinema", "arrival_preview", "from"].some((k) => q.has(k))) return null;
    const screen = q.get("screen");
    if (screen && screen !== "explore") return null;
    const rawRun = (q.get("run") || q.get("city") || "").trim();
    const runName = !rawRun || rawRun === "auto"
      ? FAST_ENTRY_DEFAULT_RUN
      : (/^runs\/([^/]+)\/export$/.exec(rawRun)?.[1] ?? rawRun);
    const byDay = OPENING_PACKETS_BY_RUN_DAY[runName];
    if (!byDay) return null;
    const rawDay = q.get("day");
    const targetDay = rawDay !== null && rawDay.trim() !== "" ? Math.round(Number(rawDay)) : 100;
    if (!Number.isFinite(targetDay)) return null;
    const entry = byDay[targetDay];
    if (!entry) return null;
    return { sourceId: `runs/${runName}/export`, runName, day: entry.day, packetUrl: entry.packetUrl, packUrl: entry.packUrl };
  } catch {
    return null;
  }
}

const prewarmedJsonByUrl = new Map<string, Promise<unknown>>();

/**
 * Starts fetching an opening packet JSON immediately (called from `viewer-boot.ts` in parallel with JS)
 * and stores the shared Promise keyed by resolved URL so `run-adapter.ts` never double-fetches.
 */
export function startFastPacketFetch(resolvedUrl: string): Promise<unknown> {
  const existing = prewarmedJsonByUrl.get(resolvedUrl);
  if (existing) return existing;
  const p = fetch(resolvedUrl, { cache: "force-cache" }).then((res) => {
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json() as Promise<unknown>;
  });
  p.catch(() => {
    if (prewarmedJsonByUrl.get(resolvedUrl) === p) prewarmedJsonByUrl.delete(resolvedUrl);
  });
  prewarmedJsonByUrl.set(resolvedUrl, p);
  return p;
}

export function getFastPacketFetch(resolvedUrl: string): Promise<unknown> | null {
  return prewarmedJsonByUrl.get(resolvedUrl) ?? null;
}

export function clearFastPacketFetchCache(): void {
  prewarmedJsonByUrl.clear();
}
