import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error: plain ES module verified alongside test/guard.test.js
import { allowedFile } from "../data-guard.js";
import { Run } from "../src/load";

interface FakeEmitter {
  on(event: string, fn: (...args: unknown[]) => void): void;
  emit(event: string, ...args: unknown[]): boolean;
}

interface FakeReq extends FakeEmitter {
  method: string;
  url: string;
  headers: Record<string, string>;
  socket: { remoteAddress?: string };
}

interface FakeRes {
  statusCode: number;
  setHeader(k: string, v: string): void;
  end(chunk?: string): void;
}

type BridgeMod = {
  isLocalRunnerRequest: (req: {
    socket?: { remoteAddress?: string | null };
    headers?: Record<string, string | string[] | undefined>;
    method?: string;
  }) => { ok: boolean; reason?: string };
  validateSandboxStartPayload: (
    raw: unknown,
    opts?: { runsRoot?: string; existingRunNames?: ReadonlySet<string> },
  ) => { ok: true; value: Record<string, unknown> } | { ok: false; status: number; error: string };
  createRunnerBridge: (opts?: {
    repoRoot?: string;
    runsRoot?: string;
    pythonExe?: string | null;
    spawnFn?: (exe: string, args: string[], opts: Record<string, unknown>) => unknown;
  }) => {
    handleCapabilities: (req: unknown, res: unknown) => void;
    handleJobs: (req: unknown, res: unknown) => void;
    cleanup: () => void;
  };
  createRunsJsonHandler: (dirOverride?: string) => (req: { url?: string }, res: FakeRes) => void;
  listRuns: (dirOverride?: string) => Array<{ name: string; live: boolean; committed_days: number; days: number }>;
};

let fsMod: {
  mkdtempSync: (p: string) => string;
  mkdirSync: (p: string, opts?: { recursive?: boolean }) => void;
  writeFileSync: (p: string, content: string) => void;
  rmSync: (p: string, opts?: { recursive?: boolean; force?: boolean }) => void;
};
let osMod: { tmpdir: () => string };
let pathMod: { join: (...parts: string[]) => string };
let EventEmitterCtor: new () => FakeEmitter;
let bridgeMod: BridgeMod;

function makeReq(opts: {
  method?: string;
  url?: string;
  remoteAddress?: string;
  headers?: Record<string, string>;
  body?: unknown;
}): FakeReq {
  const ee = new EventEmitterCtor() as FakeReq;
  ee.method = opts.method ?? "GET";
  ee.url = opts.url ?? "/";
  ee.headers = opts.headers ?? { host: "127.0.0.1:5173" };
  ee.socket = { remoteAddress: opts.remoteAddress ?? "127.0.0.1" };
  if (opts.body !== undefined) {
    const raw = typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body);
    queueMicrotask(() => {
      ee.emit("data", raw);
      ee.emit("end");
    });
  }
  return ee;
}

function makeRes() {
  let resolveDone!: () => void;
  const done = new Promise<void>((r) => {
    resolveDone = r;
  });
  const headers: Record<string, string> = {};
  let body = "";
  const res: FakeRes = {
    statusCode: 200,
    setHeader(k: string, v: string) {
      headers[k.toLowerCase()] = String(v);
    },
    end(chunk?: string) {
      if (chunk) body += chunk;
      resolveDone();
    },
  };
  return {
    res,
    done,
    get status() {
      return res.statusCode;
    },
    get headers() {
      return headers;
    },
    json() {
      return JSON.parse(body);
    },
  };
}

function makeFakeChild() {
  const child = new EventEmitterCtor() as FakeEmitter & {
    stdout: FakeEmitter;
    stderr: FakeEmitter;
    killed: boolean;
    kill: () => boolean;
  };
  child.stdout = new EventEmitterCtor();
  child.stderr = new EventEmitterCtor();
  child.killed = false;
  child.kill = () => {
    child.killed = true;
    return true;
  };
  return child;
}

describe("C5-LR-2: localhost runner bridge security & allowlist invariants", () => {
  let tmpDir: string;
  let runsDir: string;

  beforeAll(async () => {
    const fsSpec = "node:" + "fs";
    const osSpec = "node:" + "os";
    const pathSpec = "node:" + "path";
    const eventsSpec = "node:" + "events";
    const viteCfgSpec = "../vite.config" + ".ts";

    fsMod = (await import(fsSpec)) as typeof fsMod;
    osMod = (await import(osSpec)) as typeof osMod;
    pathMod = (await import(pathSpec)) as typeof pathMod;
    EventEmitterCtor = ((await import(eventsSpec)) as { EventEmitter: new () => FakeEmitter }).EventEmitter;
    bridgeMod = (await import(viteCfgSpec)) as unknown as BridgeMod;

    tmpDir = fsMod.mkdtempSync(pathMod.join(osMod.tmpdir(), "eridu-bridge-test-"));
    runsDir = pathMod.join(tmpDir, "runs");
    fsMod.mkdirSync(pathMod.join(runsDir, "sandbox-existing", "live", "observer"), { recursive: true });
    fsMod.mkdirSync(pathMod.join(runsDir, "sandbox-existing", "private"), { recursive: true });
    fsMod.writeFileSync(
      pathMod.join(runsDir, "sandbox-existing", "live", "observer", "run_manifest.json"),
      JSON.stringify({ status: "in progress", committed_days: 3, days: 20, n: 5, score: 420 }),
    );
    fsMod.writeFileSync(pathMod.join(runsDir, "sandbox-existing", "private", "secret.json"), "{}");
    fsMod.writeFileSync(pathMod.join(runsDir, "sandbox-existing", "run.sqlite"), "sqlite");
    fsMod.mkdirSync(pathMod.join(tmpDir, "tools"), { recursive: true });
    fsMod.writeFileSync(pathMod.join(tmpDir, "tools", "sandbox_run.py"), "# stub\n");
  });

  afterAll(() => {
    if (tmpDir && fsMod) {
      fsMod.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("enforces strict loopback + same-origin checks", () => {
    const { isLocalRunnerRequest } = bridgeMod;
    expect(isLocalRunnerRequest({ socket: { remoteAddress: "127.0.0.1" }, headers: { host: "127.0.0.1:5173" } }).ok).toBe(true);
    expect(isLocalRunnerRequest({ socket: { remoteAddress: "::1" }, headers: { host: "localhost:5173", origin: "http://localhost:5173" } }).ok).toBe(true);
    expect(isLocalRunnerRequest({ socket: { remoteAddress: "::ffff:127.0.0.1" }, headers: { host: "localhost:5173" } }).ok).toBe(true);

    expect(isLocalRunnerRequest({ socket: { remoteAddress: "192.168.1.42" }, headers: { host: "127.0.0.1:5173" } }).ok).toBe(false);
    expect(isLocalRunnerRequest({ socket: { remoteAddress: "" }, headers: { host: "localhost:5173" } }).ok).toBe(false);
    expect(isLocalRunnerRequest({ socket: { remoteAddress: "127.0.0.1" }, headers: { host: "evil.example.com" } }).ok).toBe(false);
    expect(
      isLocalRunnerRequest({
        socket: { remoteAddress: "127.0.0.1" },
        headers: { host: "localhost:5173", origin: "https://attacker.example" },
      }).ok,
    ).toBe(false);
    expect(
      isLocalRunnerRequest({
        socket: { remoteAddress: "127.0.0.1" },
        headers: { host: "localhost:5173", origin: "http://127.0.0.1:5173" },
      }).ok,
    ).toBe(false);
  });

  it("validates strict sandbox allowlist and blocks traversal / overwrites", () => {
    const { validateSandboxStartPayload } = bridgeMod;
    const ok = validateSandboxStartPayload(
      { mode: "sandbox_bot", bot: "steward", seats: 5, days: 25, seed: "42", preset: "castle", runId: "sandbox-fresh-1" },
      { runsRoot: runsDir },
    );
    expect(ok.ok).toBe(true);

    expect(validateSandboxStartPayload({ mode: "shell", seats: 5, days: 10, seed: "1", preset: "castle" }).ok).toBe(false);
    expect(validateSandboxStartPayload({ mode: "sandbox_bot", bot: "bash", seats: 5, days: 10, seed: "1", preset: "castle" }).ok).toBe(false);
    expect(validateSandboxStartPayload({ mode: "sandbox_bot", seats: 0, days: 10, seed: "1", preset: "castle" }).ok).toBe(false);
    expect(validateSandboxStartPayload({ mode: "sandbox_bot", seats: 21, days: 10, seed: "1", preset: "castle" }).ok).toBe(false);
    expect(validateSandboxStartPayload({ mode: "sandbox_bot", seats: 5, days: 4, seed: "1", preset: "castle" }).ok).toBe(false);
    expect(validateSandboxStartPayload({ mode: "sandbox_bot", seats: 5, days: 101, seed: "1", preset: "castle" }).ok).toBe(false);
    expect(validateSandboxStartPayload({ mode: "sandbox_bot", seats: 5, days: 10, seed: "1; rm -rf /", preset: "castle" }).ok).toBe(false);
    expect(validateSandboxStartPayload({ mode: "sandbox_bot", seats: 5, days: 10, seed: "1", preset: "custom" }).ok).toBe(false);

    for (const badId of ["../escape", "sandbox-../escape", "astra-castle-n20-01", "sandbox-a/b", "sandbox-a\\b", "sandbox-UPPER"]) {
      const r = validateSandboxStartPayload(
        { mode: "sandbox_bot", seats: 5, days: 10, seed: "1", preset: "castle", runId: badId },
        { runsRoot: runsDir },
      );
      expect(r.ok).toBe(false);
    }

    const conflict = validateSandboxStartPayload(
      { mode: "sandbox_bot", seats: 5, days: 10, seed: "1", preset: "castle", runId: "sandbox-existing" },
      { runsRoot: runsDir },
    );
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) expect(conflict.status).toBe(409);
  });

  it("handles capabilities, spawn (shell: false), log progress, concurrency cap, and stop", async () => {
    const spawned: { exe: string; args: string[]; opts: Record<string, unknown>; child: ReturnType<typeof makeFakeChild> }[] = [];
    const bridge = bridgeMod.createRunnerBridge({
      repoRoot: tmpDir,
      runsRoot: runsDir,
      pythonExe: "python-mock",
      spawnFn: (exe, args, opts) => {
        const child = makeFakeChild();
        spawned.push({ exe, args, opts, child });
        return child;
      },
    });

    const res403 = makeRes();
    bridge.handleCapabilities(makeReq({ remoteAddress: "203.0.113.5" }), res403.res);
    await res403.done;
    expect(res403.status).toBe(403);

    const resCaps = makeRes();
    bridge.handleCapabilities(makeReq({ remoteAddress: "127.0.0.1" }), resCaps.res);
    await resCaps.done;
    expect(resCaps.status).toBe(200);
    expect(resCaps.json()).toMatchObject({
      localRunner: true,
      pythonAvailable: true,
      activeLiveRuns: 1,
      maxSeats: 20,
      presets: ["castle", "machines", "full"],
    });

    const resStart1 = makeRes();
    bridge.handleJobs(
      makeReq({
        method: "POST",
        url: "/start",
        body: { mode: "sandbox_bot", bot: "steward", seats: 3, days: 12, seed: "7", preset: "castle", runId: "sandbox-job-one" },
      }),
      resStart1.res,
    );
    await resStart1.done;
    expect(resStart1.status).toBe(201);
    const job1 = resStart1.json().job;
    expect(job1.runId).toBe("sandbox-job-one");
    expect(spawned).toHaveLength(1);
    expect(spawned[0]!.opts.shell).toBe(false);

    spawned[0]!.child.stdout.emit("data", "[sandbox] status=running day=5/12 score=990\n");
    const resList = makeRes();
    bridge.handleJobs(makeReq({ method: "GET", url: "/" }), resList.res);
    await resList.done;
    expect(resList.json().jobs[0]).toMatchObject({ id: job1.id, status: "running", committedDays: 5, score: 990 });

    const resStart2 = makeRes();
    bridge.handleJobs(
      makeReq({
        method: "POST",
        url: "/start",
        body: { mode: "sandbox_bot", bot: "builder", seats: 2, days: 10, seed: "2", preset: "full", runId: "sandbox-job-two" },
      }),
      resStart2.res,
    );
    await resStart2.done;
    expect(resStart2.status).toBe(201);

    const resStart3 = makeRes();
    bridge.handleJobs(
      makeReq({
        method: "POST",
        url: "/start",
        body: { mode: "sandbox_bot", seats: 2, days: 10, seed: "3", preset: "castle", runId: "sandbox-job-three" },
      }),
      resStart3.res,
    );
    await resStart3.done;
    expect(resStart3.status).toBe(429);

    const resStop = makeRes();
    bridge.handleJobs(makeReq({ method: "POST", url: `/${job1.id}/stop` }), resStop.res);
    await resStop.done;
    expect(resStop.status).toBe(200);
    expect(resStop.json().job.status).toBe("stopped");
    expect(spawned[0]!.child.killed).toBe(true);
    bridge.cleanup();
  });

  it("preserves data-guard.js security invariants and ?live=1 catalog freshness", async () => {
    expect(allowedFile([runsDir], pathMod.join(runsDir, "sandbox-existing", "live", "observer", "run_manifest.json"), false)).not.toBeNull();
    expect(allowedFile([runsDir], pathMod.join(runsDir, "sandbox-existing", "run.sqlite"), true)).toBeNull();
    expect(allowedFile([runsDir], pathMod.join(runsDir, "sandbox-existing", "private", "secret.json"), false)).toBeNull();
    expect(allowedFile([runsDir], pathMod.join(runsDir, "..", "tools", "sandbox_run.py"), true)).toBeNull();

    const handler = bridgeMod.createRunsJsonHandler(runsDir);
    const res = makeRes();
    handler({ url: "/runs.json?live=1" }, res.res);
    await res.done;
    expect(res.status).toBe(200);
    const entries = res.json();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ name: "sandbox-existing", live: true, committed_days: 3, days: 20 });
    expect(bridgeMod.listRuns(runsDir)[0]!.committed_days).toBe(3);
  });
});

describe("C5-LR-1: Run.refreshLive() incremental streaming refresh", () => {
  it("reloads manifest & daily_summary while preserving immutable cached past-day snapshots", async () => {
    let committed = 2;
    let score = 200;
    const fetchCounts = new Map<string, number>();

    const fetcher = async (rel: string): Promise<string | null> => {
      fetchCounts.set(rel, (fetchCounts.get(rel) ?? 0) + 1);
      if (rel === "observer/run_manifest.json") {
        return JSON.stringify({
          run_id: "sandbox-live-1",
          status: committed < 10 ? "in progress" : "complete",
          committed_days: committed,
          days: 10,
          n: 1,
          seats: ["Agent-1"],
          score,
        });
      }
      if (rel === "observer/aggregates/daily_summary.json") {
        const days = Array.from({ length: committed }, (_, i) => ({
          day: i + 1,
          score: (i + 1) * 100,
          wealth: 147 + (i + 1) * 100,
        }));
        return JSON.stringify({ days });
      }
      if (rel === "observer/aggregates/delivery_audit.json") {
        return JSON.stringify({ messages: { leaks: 0 } });
      }
      if (rel === "observer/aggregates/compute_summary.json") {
        return JSON.stringify({ per_seat: {} });
      }
      const m = /^observer\/snapshots\/day-(\d{3})\.json$/.exec(rel);
      if (m) {
        const d = Number(m[1]);
        if (d > committed) return null;
        return JSON.stringify({ day: d, score: d * 100, seats: { "Agent-1": { coin: 30, stock: {}, auto: {} } } });
      }
      return null;
    };

    const run = await new Run(fetcher).open();
    expect(run.manifest.committed_days).toBe(2);
    await run.snapshot(1);
    await run.snapshot(2);
    expect(fetchCounts.get("observer/snapshots/day-001.json")).toBe(1);
    expect(fetchCounts.get("observer/snapshots/day-002.json")).toBe(1);

    committed = 3;
    score = 350;
    const delta = await run.refreshLive();
    expect(delta).toMatchObject({
      prevCommittedDays: 2,
      committedDays: 3,
      targetDays: 10,
      status: "in progress",
      score: 350,
    });
    expect(run.summary).toHaveLength(3);

    await run.snapshot(1);
    await run.snapshot(2);
    const s3 = await run.snapshot(3);
    expect(s3.day).toBe(3);
    expect(fetchCounts.get("observer/snapshots/day-001.json")).toBe(1);
    expect(fetchCounts.get("observer/snapshots/day-002.json")).toBe(1);
    expect(fetchCounts.get("observer/snapshots/day-003.json")).toBe(1);
  });
});
