// Default shard count for pack-all-runs.mjs: as many shards as fit in free RAM, never more than the old fixed 4.
import os from "node:os";

const GiB = 1024 ** 3;
// One shard packing the largest city (astra-castle-n20-01, 101 days, 923 MB of events) peaked at 2.0 GB RSS.
export const SHARD_PEAK_BYTES = 2.25 * GiB;
// Left for the OS and anything else running (the same floor tools/opus_grid_overnight.py keeps: MIN_FREE_RAM_GB).
export const RAM_RESERVE_BYTES = 1.5 * GiB;
export const MAX_DEFAULT_JOBS = 4;

export function defaultJobs(freeBytes = os.freemem(), cpus = os.availableParallelism()) {
  const byRam = Math.floor((freeBytes - RAM_RESERVE_BYTES) / SHARD_PEAK_BYTES);
  return Math.max(1, Math.min(MAX_DEFAULT_JOBS, cpus, byRam));
}

// `--jobs N` wins when given and valid; otherwise the RAM-aware default.
export function resolveJobs(args, freeBytes = os.freemem(), cpus = os.availableParallelism()) {
  const i = args.indexOf("--jobs");
  const explicit = i >= 0 ? Math.floor(Number(args[i + 1])) : NaN;
  if (explicit >= 1) return { jobs: explicit, source: "--jobs" };
  return { jobs: defaultJobs(freeBytes, cpus), source: `${(freeBytes / GiB).toFixed(1)} GiB free` };
}
