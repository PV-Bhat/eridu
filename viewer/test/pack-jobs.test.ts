import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs build script without type declarations
import { defaultJobs, resolveJobs, SHARD_PEAK_BYTES, RAM_RESERVE_BYTES } from "../scripts/pack-jobs.mjs";

const GiB = 1024 ** 3;

describe("pack-all-runs default shard count", () => {
  it("keeps the old 4 shards when RAM is plentiful", () => {
    expect(defaultJobs(20 * GiB, 16)).toBe(4);
  });
  it("drops shards as free RAM shrinks, never below 1", () => {
    expect(defaultJobs(RAM_RESERVE_BYTES + 2 * SHARD_PEAK_BYTES + 1, 16)).toBe(2);
    expect(defaultJobs(RAM_RESERVE_BYTES + SHARD_PEAK_BYTES, 16)).toBe(1);
    expect(defaultJobs(1 * GiB, 16)).toBe(1);
    expect(defaultJobs(0, 16)).toBe(1);
  });
  it("never exceeds the CPU count", () => {
    expect(defaultJobs(64 * GiB, 2)).toBe(2);
  });
  it("respects an explicit --jobs, even above the RAM default", () => {
    expect(resolveJobs(["--jobs", "6"], 1 * GiB, 16)).toEqual({ jobs: 6, source: "--jobs" });
    expect(resolveJobs(["--jobs", "0"], 20 * GiB, 16).jobs).toBe(4);
    expect(resolveJobs(["--jobs", "x"], 3 * GiB, 16).jobs).toBe(1);
    expect(resolveJobs([], 6.5 * GiB, 16).jobs).toBe(2);
  });
});
