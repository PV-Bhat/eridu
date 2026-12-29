import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error: plain ES module verified alongside test/guard.test.js
import { allowedFile } from "../data-guard.js";
import type { ObserverEvent } from "../src/events.gen";
import { Run } from "../src/load";
import { extractAgentWakeTrace, findNextAnomalyDay } from "../src/prototype/wake-trace";
import type { Snapshot } from "../src/types";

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
  validateAfterlifeStartPayload: (
    raw: unknown,
    opts: { runsRoot: string; activeRunIds?: ReadonlySet<string> },
  ) => { ok: true; value: Record<string, unknown> } | { ok: false; status: number; error: string };
  readBoundedTailLines: (
    allowedRoot: string,
    candidatePath: string,
    maxLines?: number,
    maxBytes?: number,
  ) => string[] | null;
  redactSensitiveHomePaths: (text: string) => string;
  computeLivePaceAndEta: (opts: {
    liveLogLines?: readonly string[] | null;
    committedDays: number;
    targetDays: number;
    manifestMtimeMs?: number;
    startTimeMs?: number;
  }) => { paceSecPerDay: number | null; etaSeconds: number | null };
  createRunnerBridge: (opts?: {
    repoRoot?: string;
    runsRoot?: string;
    pythonExe?: string | null;
    spawnFn?: (exe: string, args: string[], opts: Record<string, unknown>) => unknown;
  }) => {
    handleCapabilities: (req: unknown, res: unknown) => void;
    handleLiveTail: (req: unknown, res: unknown) => void;
    handleJobs: (req: unknown, res: unknown) => void;
    cleanup: () => void;
  };
  createRunsJsonHandler: (dirOverride?: string) => (req: { url?: string }, res: FakeRes) => void;
  replayLibrary: (root:string, localRoot:string) => {
    entries(): {name:string}[];
    observer(rel:string): string | null;
    continuation(name:string): string | null;
  };
  writeReplayPack: (dir:string, out:string, names:string[]) => Promise<void>;
  listRuns: (dirOverride?: string) => Array<{ name: string; live: boolean; committed_days: number; days: number }>;
};

let fsMod: {
  readFileSync: (p:string,encoding:"utf8") => string;
  existsSync: (p:string) => boolean;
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
    fsMod.writeFileSync(pathMod.join(tmpDir, "tools", "machine_only.py"), "# stub\n");

    // C6-LR-2 live log + heartbeat fixtures
    const longLog = Array.from({ length: 120 }, (_, i) => `[day ${i + 1}] tick ok score=${(i + 1) * 10}`).join("\n") + "\n";
    fsMod.writeFileSync(pathMod.join(runsDir, "astra-live-tail.log"), longLog);
    fsMod.writeFileSync(
      pathMod.join(runsDir, "codex_contrib_status.json"),
      JSON.stringify({
        updated_at: "2026-04-20T01:02:03Z",
        codex_weekly_pct_left: 72.5,
        free_ram_gb: 14.2,
        active: { "astra-live-tail": { day: 37, seats: 20, pid: 4321 } },
      }),
    );

    // C6-LR-4 completed runs fixtures (eligible vs already has machine_only.json vs in-progress export)
    fsMod.mkdirSync(pathMod.join(runsDir, "completed-no-mo", "export", "observer"), { recursive: true });
    fsMod.writeFileSync(
      pathMod.join(runsDir, "completed-no-mo", "export", "observer", "run_manifest.json"),
      JSON.stringify({ status: "complete", committed_days: 100, days: 100, n: 5, seed: "7", score: 12000 }),
    );
    fsMod.writeFileSync(pathMod.join(runsDir, "completed-no-mo", "run.sqlite"), "sqlite");

    fsMod.mkdirSync(pathMod.join(runsDir, "completed-no-mo-2", "export", "observer"), { recursive: true });
    fsMod.writeFileSync(
      pathMod.join(runsDir, "completed-no-mo-2", "export", "observer", "run_manifest.json"),
      JSON.stringify({ status: "complete", committed_days: 100, days: 100, n: 3, seed: "2", score: 8000 }),
    );
    fsMod.writeFileSync(pathMod.join(runsDir, "completed-no-mo-2", "run.sqlite"), "sqlite");

    fsMod.mkdirSync(pathMod.join(runsDir, "completed-no-mo-3", "export", "observer"), { recursive: true });
    fsMod.writeFileSync(
      pathMod.join(runsDir, "completed-no-mo-3", "export", "observer", "run_manifest.json"),
      JSON.stringify({ status: "complete", committed_days: 100, days: 100, n: 3, seed: "3", score: 8100 }),
    );
    fsMod.writeFileSync(pathMod.join(runsDir, "completed-no-mo-3", "run.sqlite"), "sqlite");

    fsMod.mkdirSync(pathMod.join(runsDir, "completed-has-mo", "export", "observer"), { recursive: true });
    fsMod.writeFileSync(
      pathMod.join(runsDir, "completed-has-mo", "export", "observer", "run_manifest.json"),
      JSON.stringify({ status: "complete", committed_days: 100, days: 100, n: 5, seed: "9", score: 15000 }),
    );
    fsMod.writeFileSync(pathMod.join(runsDir, "completed-has-mo", "run.sqlite"), "sqlite");
    fsMod.writeFileSync(pathMod.join(runsDir, "completed-has-mo", "machine_only.json"), JSON.stringify({ days: [] }));

    fsMod.mkdirSync(pathMod.join(runsDir, "still-running-export", "export", "observer"), { recursive: true });
    fsMod.writeFileSync(
      pathMod.join(runsDir, "still-running-export", "export", "observer", "run_manifest.json"),
      JSON.stringify({ status: "in progress", committed_days: 40, days: 100, n: 5, seed: "1", score: 4000 }),
    );
    fsMod.writeFileSync(pathMod.join(runsDir, "still-running-export", "run.sqlite"), "sqlite");

    // C7-LR-1 stale 2-line log with OS username PII + rich live/observer pulse fixtures
    fsMod.writeFileSync(
      pathMod.join(runsDir, "astra-pulse-test.log"),
      "codex timeout set to 600 s for this process\npre-flight: isolated home C:\\Users\\astro\\.armor-exchange\\codex-home (no AGENTS.md)\n",
    );
    fsMod.writeFileSync(
      pathMod.join(runsDir, "astra-pulse-test.live.log"),
      "22:16:46 exported\n23:10:00 exported\n00:26:44 exported\n",
    );
    fsMod.mkdirSync(pathMod.join(runsDir, "astra-pulse-test", "live", "observer", "aggregates"), { recursive: true });
    fsMod.mkdirSync(pathMod.join(runsDir, "astra-pulse-test", "live", "observer", "events"), { recursive: true });
    fsMod.writeFileSync(
      pathMod.join(runsDir, "astra-pulse-test", "live", "observer", "run_manifest.json"),
      JSON.stringify({ status: "in progress", committed_days: 12, days: 100, n: 20, score: 42000 }),
    );
    fsMod.writeFileSync(
      pathMod.join(runsDir, "astra-pulse-test", "live", "observer", "aggregates", "daily_summary.json"),
      JSON.stringify({
        days: [
          { day: 11, score: 36000, workers: 410, orders_settled: 2, refusals: 1, automation: { policies: 18 } },
          { day: 12, score: 42000, workers: 480, orders_settled: 4, refusals: 2, automation: { policies: 24 } },
        ],
      }),
    );
    fsMod.writeFileSync(
      pathMod.join(runsDir, "astra-pulse-test", "live", "observer", "events", "day-012.jsonl"),
      [
        JSON.stringify({ type: "building_placed", day: 12, seat: "Agent-1", data: { building: "b1", building_type: "kiln" } }),
        JSON.stringify({ type: "castle_completed", day: 12, seat: null, data: { level: 2, book_value: 2000 } }),
        JSON.stringify({ type: "board_posted", day: 12, seat: "Agent-1", data: { text: "Delivering timber from /home/secretuser/work" } }),
        JSON.stringify({ type: "action_refused", day: 12, seat: "Agent-2", data: { action: "buy", reason: "no_coin" } }),
      ].join("\n") + "\n",
    );
  }, 60_000); // It imports vite.config.ts, which is slow while the full suite runs.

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
      activeLiveRuns: 3, // sandbox-existing + still-running-export + observer-pulse fixture in beforeAll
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

  it("mounts completed observers only, with local precedence and no private access", () => {
    const library = bridgeMod.replayLibrary(runsDir, pathMod.join(tmpDir,"empty"));
    const names = library.entries().map(r=>r.name);
    expect(names).toContain("completed-has-mo");
    expect(names).not.toContain("still-running-export");
    expect(names).not.toContain("sandbox-existing");
    const manifest = "runs/completed-has-mo/export/observer/run_manifest.json";
    expect(library.observer(manifest)).toBeTruthy();
    expect(library.continuation("completed-has-mo")).toBeTruthy();
    expect(library.observer("runs/completed-has-mo/run.sqlite")).toBeNull();
    expect(library.observer("runs/sandbox-existing/private/secret.json")).toBeNull();
    expect(library.observer("runs/completed-has-mo/export/observer/../../run.sqlite")).toBeNull();
    expect(bridgeMod.replayLibrary(runsDir,runsDir).observer(manifest)).toBeNull();
  });

  it("packs just the requested observer and excludes raw events and journals", async () => {
    const name="completed-no-mo", out=pathMod.join(tmpDir,"pack");
    const root=pathMod.join(runsDir,name,"export","observer");
    for (const folder of ["aggregates","events","snapshots"]) fsMod.mkdirSync(pathMod.join(root,folder));
    fsMod.writeFileSync(pathMod.join(root,"run_manifest.json"),JSON.stringify({
      status:"complete", committed_days:1, days:1, n:5, seed:"7", score:45,
    }));
    for (const file of ["daily_summary","delivery_audit","compute_summary"])
      fsMod.writeFileSync(pathMod.join(root,"aggregates",file+".json"),"[]");
    for (const n of ["000","001"]) fsMod.writeFileSync(pathMod.join(root,"snapshots","day-"+n+".json"),"{}");
    fsMod.writeFileSync(pathMod.join(root,"events","day-001.jsonl"),'{"type":"unknown","secret":"exclude-me"}\n');
    await expect(bridgeMod.writeReplayPack(runsDir,out,["still-running-export"])).rejects.toThrow();
    await expect(bridgeMod.writeReplayPack(runsDir,pathMod.join(tmpDir,"invalid"),[name])).rejects.toThrow("Unrecognized observer event");
    fsMod.writeFileSync(pathMod.join(root,"events","day-001.jsonl"),
      '{"type":"day_started","day":1,"data":{"order":[]}}\n{"type":"channel_delivery_checked","data":{"text":"exclude-me"}}\n');
    await bridgeMod.writeReplayPack(runsDir,out,[name]);
    const read=(file:string)=>fsMod.readFileSync(pathMod.join(out,file),"utf8");
    expect(JSON.parse(read("runs.json")).map((e:{name:string})=>e.name)).toEqual([name]);
    expect(JSON.parse(read("runs.json"))[0].packed_continuation).toBe(false);
    expect(JSON.parse(read("api/capabilities")).localRunner).toBe(false);
    expect(read("replay.sha256")).toContain("aggregates/delivery_audit.json");
    expect(read("replay.sha256")).toContain("aggregates/compute_summary.json");
    expect(read("cache/events/runs/"+name+"/export/day-001.json")).not.toContain("exclude-me");
    expect(read("cache/events/runs/"+name+"/export/day-001.json")).toContain("day_started");
    expect(fsMod.existsSync(pathMod.join(out,"data","runs",name,"run.sqlite"))).toBe(false);
    expect(fsMod.existsSync(pathMod.join(out,"data","runs",name,"export","observer","events"))).toBe(false);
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
    const sandboxEntry = entries.find((e: { name: string }) => e.name === "sandbox-existing");
    expect(sandboxEntry).toMatchObject({ name: "sandbox-existing", live: true, committed_days: 3, days: 20 });
    expect(bridgeMod.listRuns(runsDir).find((e) => e.name === "sandbox-existing")!.committed_days).toBe(3);
  });

  it("C6-LR-2: serves bounded localhost-only live log tails + heartbeat and blocks traversal", async () => {
    const bridge = bridgeMod.createRunnerBridge({
      repoRoot: tmpDir,
      runsRoot: runsDir,
      pythonExe: "python-mock",
    });

    const res403 = makeRes();
    bridge.handleLiveTail(makeReq({ remoteAddress: "198.51.100.7", url: "/?run=astra-live-tail" }), res403.res);
    await res403.done;
    expect(res403.status).toBe(403);

    for (const bad of ["", "../tools/sandbox_run", ".env", "a/b", "bad;cmd"]) {
      const res400 = makeRes();
      bridge.handleLiveTail(makeReq({ url: `/?run=${encodeURIComponent(bad)}` }), res400.res);
      await res400.done;
      expect(res400.status).toBe(400);
    }

    const res404 = makeRes();
    bridge.handleLiveTail(makeReq({ url: "/?run=nonexistent-run-xyz" }), res404.res);
    await res404.done;
    expect(res404.status).toBe(404);

    const resOk = makeRes();
    bridge.handleLiveTail(makeReq({ url: "/?run=astra-live-tail" }), resOk.res);
    await resOk.done;
    expect(resOk.status).toBe(200);
    const body = resOk.json();
    expect(body.run).toBe("astra-live-tail");
    expect(body.source).toBe("astra-live-tail.log");
    expect(body.lines).toHaveLength(80);
    expect(body.lines[0]).toBe("[day 41] tick ok score=410");
    expect(body.lines[79]).toBe("[day 120] tick ok score=1200");
    expect(body.heartbeat).toMatchObject({
      day: 37,
      seats: 20,
      pid: 4321,
      codexWeeklyPctLeft: 72.5,
      freeRamGb: 14.2,
    });

    // Fallback to live/observer/run_manifest.json when no .log or codex_contrib_status entry exists
    const resFallback = makeRes();
    bridge.handleLiveTail(makeReq({ url: "/?run=sandbox-existing" }), resFallback.res);
    await resFallback.done;
    expect(resFallback.status).toBe(200);
    expect(resFallback.json()).toMatchObject({
      run: "sandbox-existing",
      source: null,
      lines: [],
      heartbeat: { day: 3, seats: 5 },
    });

    // Containment check prevents escaping runsRoot
    expect(bridgeMod.readBoundedTailLines(runsDir, pathMod.join(tmpDir, "tools", "sandbox_run.py"))).toBeNull();
    bridge.cleanup();
  });

  it("C7-LR-1: redacts OS home-path PII, computes midnight-crossing pace/ETA, and synthesizes live/observer pulse", async () => {
    const { redactSensitiveHomePaths, computeLivePaceAndEta } = bridgeMod;

    expect(redactSensitiveHomePaths("home C:\\Users\\astro\\.armor-exchange\\codex-home")).toBe(
      "home ~\\.armor-exchange\\codex-home",
    );
    expect(redactSensitiveHomePaths("path D:/Users/jane.doe/Eridu/runs")).toBe("path ~/Eridu/runs");
    expect(redactSensitiveHomePaths("mac /Users/alice/dev/eridu linux /home/bob/.config")).toBe(
      "mac ~/dev/eridu linux ~/.config",
    );
    expect(redactSensitiveHomePaths("GET /api/live-tail?run=astra-castle-n20-02")).toBe(
      "GET /api/live-tail?run=astra-castle-n20-02",
    );

    const pace = computeLivePaceAndEta({
      liveLogLines: ["22:16:46 exported", "23:45:00 exported", "00:26:44 exported"],
      committedDays: 89,
      targetDays: 100,
    });
    expect(pace.paceSecPerDay).toBeCloseTo(87.6, 0);
    expect(pace.etaSeconds).toBeGreaterThan(900);
    expect(pace.etaSeconds).toBeLessThan(1050);

    const bridge = bridgeMod.createRunnerBridge({
      repoRoot: tmpDir,
      runsRoot: runsDir,
      pythonExe: "python-mock",
    });
    const res = makeRes();
    bridge.handleLiveTail(makeReq({ url: "/?run=astra-pulse-test" }), res.res);
    await res.done;
    expect(res.status).toBe(200);
    const body = res.json();
    expect(body.source).toBe("astra-pulse-test.log + live/observer");
    expect(body.paceSecPerDay).toBeGreaterThan(0);
    expect(body.etaSeconds).toBeGreaterThan(0);
    const joined = body.lines.join("\n");
    expect(joined).not.toContain("astro");
    expect(joined).not.toContain("secretuser");
    expect(joined).toContain("~\\.armor-exchange\\codex-home");
    expect(joined).toContain("[live] last export 00:26:44");
    expect(joined).toContain("[observer] D12 score 42k (+6.0k)");
    expect(joined).toContain("[event] D12 Citadel completed L2");
    expect(joined).toContain("[board] Agent-1: Delivering timber from ~/work");
    bridge.cleanup();
  });

  it("C6-LR-4: validates & spawns 0-LLM afterlife machine_only.py with shell:false and concurrency cap", async () => {
    const { validateAfterlifeStartPayload } = bridgeMod;
    expect(validateAfterlifeStartPayload({ runId: "completed-no-mo", to: 400 }, { runsRoot: runsDir }).ok).toBe(true);
    expect(validateAfterlifeStartPayload({ runId: "../escape", to: 400 }, { runsRoot: runsDir }).ok).toBe(false);
    expect(validateAfterlifeStartPayload({ runId: ".env", to: 400 }, { runsRoot: runsDir }).ok).toBe(false);
    expect(validateAfterlifeStartPayload({ runId: "completed-no-mo", to: 119 }, { runsRoot: runsDir }).ok).toBe(false);
    expect(validateAfterlifeStartPayload({ runId: "completed-no-mo", to: 401 }, { runsRoot: runsDir }).ok).toBe(false);

    const missing = validateAfterlifeStartPayload({ runId: "does-not-exist", to: 400 }, { runsRoot: runsDir });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.status).toBe(404);

    const exists = validateAfterlifeStartPayload({ runId: "completed-has-mo", to: 400 }, { runsRoot: runsDir });
    expect(exists.ok).toBe(false);
    if (!exists.ok) expect(exists.status).toBe(409);

    const inProg = validateAfterlifeStartPayload({ runId: "still-running-export", to: 400 }, { runsRoot: runsDir });
    expect(inProg.ok).toBe(false);
    if (!inProg.ok) expect(inProg.status).toBe(400);

    const dupActive = validateAfterlifeStartPayload(
      { runId: "completed-no-mo", to: 400 },
      { runsRoot: runsDir, activeRunIds: new Set(["completed-no-mo"]) },
    );
    expect(dupActive.ok).toBe(false);
    if (!dupActive.ok) expect(dupActive.status).toBe(409);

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
    bridge.handleJobs(
      makeReq({ method: "POST", url: "/afterlife", remoteAddress: "203.0.113.9", body: { runId: "completed-no-mo" } }),
      res403.res,
    );
    await res403.done;
    expect(res403.status).toBe(403);

    const res1 = makeRes();
    bridge.handleJobs(
      makeReq({ method: "POST", url: "/afterlife", body: { runId: "completed-no-mo", to: 400 } }),
      res1.res,
    );
    await res1.done;
    expect(res1.status).toBe(201);
    const job1 = res1.json().job;
    expect(job1).toMatchObject({ runId: "completed-no-mo", mode: "afterlife", days: 400, status: "running" });
    expect(spawned).toHaveLength(1);
    expect(spawned[0]!.opts.shell).toBe(false);
    expect(spawned[0]!.args[0]).toContain("machine_only.py");
    expect(spawned[0]!.args.slice(-2)).toEqual(["--to", "400"]);

    spawned[0]!.child.stdout.emit("data", "completed-no-mo: day 100 12,000 -> day 400 84,500\n");
    const resList = makeRes();
    bridge.handleJobs(makeReq({ method: "GET", url: "/" }), resList.res);
    await resList.done;
    expect(resList.json().jobs[0]).toMatchObject({ id: job1.id, committedDays: 400, score: 84500 });

    const res2 = makeRes();
    bridge.handleJobs(
      makeReq({ method: "POST", url: "/afterlife", body: { runId: "completed-no-mo-2", to: 300 } }),
      res2.res,
    );
    await res2.done;
    expect(res2.status).toBe(201);

    const res3 = makeRes();
    bridge.handleJobs(
      makeReq({ method: "POST", url: "/afterlife", body: { runId: "completed-no-mo-3", to: 300 } }),
      res3.res,
    );
    await res3.done;
    expect(res3.status).toBe(429);

    spawned[0]!.child.emit("close", 0);
    const resAfterClose = makeRes();
    bridge.handleJobs(makeReq({ method: "GET", url: "/" }), resAfterClose.res);
    await resAfterClose.done;
    const finished = resAfterClose.json().jobs.find((j: { id: string }) => j.id === job1.id);
    expect(finished.status).toBe("complete");
    bridge.cleanup();
  });
});

describe("C6-LR-1: extractAgentWakeTrace per-agent forensics", () => {
  it("extracts wake gate, compute waterfall, manual actions, policy loops/nodes, refusals, and sleep", () => {
    const events: ObserverEvent[] = [
      {
        type: "wake_gate",
        day: 12,
        phase: "open",
        seat: "Agent-1",
        provenance: "engine",
        data: { woke: true, cause: "signal:grain_low" },
      },
      {
        type: "compute_changed",
        day: 12,
        phase: "open",
        seat: "Agent-1",
        provenance: "engine",
        data: {
          opening: 20,
          grant: 10,
          spent: 8,
          saved: 2,
          sent: 3,
          received: 1,
          returned: 0,
          lost: 0,
          bonus: 4,
          closing: 24,
          effort: "high",
        },
      },
      {
        type: "action_applied",
        day: 12,
        phase: "actions",
        seat: "Agent-1",
        provenance: "manual",
        data: { action: "build mill", result: "built mill #2" },
      },
      {
        type: "action_refused",
        day: 12,
        phase: "actions",
        seat: "Agent-1",
        provenance: "manual",
        data: { action: "buy timber", reason: "insufficient_coin", charged: false },
      },
      {
        type: "policy_fired",
        day: 12,
        phase: "policies",
        seat: "Agent-1",
        provenance: "engine",
        data: {
          policy: "P-1",
          name: "bake_loop",
          version: 3,
          trigger: "expr",
          do: "bake bread",
          branch: "do",
          outcome: "applied",
          reason: "",
          allowance_left: 5,
          outflow_value: 0,
          steps_ok: 2,
          steps_total: 2,
          eval_nodes: 14,
          loops: [{ passes: 3 }, { passes: 2 }],
        },
      },
      {
        type: "sleep_changed",
        day: 12,
        phase: "close",
        seat: "Agent-1",
        provenance: "manual",
        data: { asleep: true, until: "day 16" },
      },
      // Event for another seat must be ignored
      {
        type: "action_applied",
        day: 12,
        phase: "actions",
        seat: "Agent-2",
        provenance: "manual",
        data: { action: "harvest", result: "ok" },
      },
    ];

    const trace = extractAgentWakeTrace(events, null, "Agent-1", 12);
    expect(trace.seat).toBe("Agent-1");
    expect(trace.day).toBe(12);
    expect(trace.awake).toBe(true);
    expect(trace.wakeCause).toBe("signal:grain_low");
    expect(trace.effort).toBe("high");
    expect(trace.sleepUntil).toBe("day 16");
    expect(trace.manualCount).toBe(1);
    expect(trace.policyCount).toBe(1);
    expect(trace.refusalCount).toBe(1);
    expect(trace.totalEvalNodes).toBe(14);
    expect(trace.totalLoopPasses).toBe(5);
    expect(trace.compute).toMatchObject({ opening: 20, grant: 10, spent: 8, closing: 24, bonus: 4 });
    expect(trace.steps).toHaveLength(4);
    expect(trace.steps[2]).toMatchObject({
      kind: "policy_fired",
      label: "bake_loop (P-1)",
      branch: "do",
      evalNodes: 14,
      loopPasses: 5,
      allowanceLeft: 5,
    });
  });

  it("falls back to snapshot auto state when day events are absent", () => {
    const snap = {
      day: 25,
      seats: {
        "Agent-3": {
          auto: {
            awake: false,
            effort: "low",
            balance: 45,
            bonus: 6,
            sleep: { until: "day 30" },
            machine: { nodes_used: 9 },
          },
        },
      },
    } as unknown as Snapshot;

    const trace = extractAgentWakeTrace([], snap, "Agent-3");
    expect(trace.day).toBe(25);
    expect(trace.awake).toBe(false);
    expect(trace.wakeCause).toBe("sleeping");
    expect(trace.effort).toBe("low");
    expect(trace.sleepUntil).toBe("day 30");
    expect(trace.totalEvalNodes).toBe(9);
    expect(trace.compute).toMatchObject({ opening: 45, closing: 45, bonus: 6 });
    expect(trace.steps).toHaveLength(0);
  });

  it("C7-LR-2: resolves E-10 policy source, deduplicated signal reads, failed_step, and cross-day anomaly jumps", () => {
    const snap = {
      day: 87,
      seats: {
        "Agent-1": {
          auto: {
            awake: true,
            effort: "medium",
            balance: 80,
            bonus: 2,
            sleep: null,
            machine: {
              nodes_used: 780,
              signals: {
                "Agent-1/s6": { id: "Agent-1/s6", name: "timber_stock", kind: "expr", value: 3570 },
                s5: { id: "s5", name: "free_workers", kind: "expr", value: 37 },
              },
              policies: {
                p52: {
                  id: "Agent-1/p52",
                  name: "expand_brickworks",
                  version: 2,
                  when: { op: ">=", args: ["timber_stock", 1000] },
                  do: [{ op: "build", type: "kiln" }, { op: "upgrade", type: "kiln" }],
                  else: [],
                  import: "Agent-3/p12",
                },
              },
              policy_order: ["p52"],
            },
          },
        },
      },
    } as unknown as Snapshot;

    const events: ObserverEvent[] = [
      {
        type: "policy_fired",
        day: 87,
        phase: "policies",
        seat: "Agent-1",
        provenance: "engine",
        data: {
          policy: "Agent-1/p52",
          name: "expand_brickworks",
          version: 2,
          trigger: "expr",
          do: "let",
          branch: "do",
          outcome: "partial",
          reason: "insufficient_coin",
          failed_step: 1,
          allowance_left: 2,
          outflow_value: 0,
          steps_ok: 1,
          steps_total: 2,
          eval_nodes: 780,
          reads: [
            { kind: "signal", mode: "sig", ref: "Agent-1/s6", value: 3570 },
            { kind: "signal", mode: "sig", ref: "Agent-1/s5", value: 37 },
            { kind: "signal", mode: "sig", ref: "Agent-1/s5", value: 37 },
          ],
          loops: [{ passes: 39 }, { passes: 6 }],
        },
      },
    ];

    const trace = extractAgentWakeTrace(events, snap, "Agent-1", 87);
    expect(trace.steps).toHaveLength(1);
    const step = trace.steps[0]!;
    expect(step.failedStep).toBe(1);
    expect(step.reads).toHaveLength(2);
    expect(step.reads![0]).toMatchObject({ ref: "Agent-1/s6", name: "timber_stock", valueText: "3570" });
    expect(step.reads![1]).toMatchObject({ ref: "Agent-1/s5", name: "free_workers", valueText: "37" });
    expect(step.policySource).toMatchObject({
      policyId: "Agent-1/p52",
      name: "expand_brickworks",
      version: 2,
      branchLabel: "do",
      importedFrom: "Agent-3/p12",
    });
    expect(step.policySource!.branchSteps).toHaveLength(2);
    expect(step.policySource!.triggerText).toContain("timber_stock");

    expect(findNextAnomalyDay([4, 12, 27, 45], 12, "prev")).toBe(4);
    expect(findNextAnomalyDay([4, 12, 27, 45], 12, "next")).toBe(27);
    expect(findNextAnomalyDay([4, 12, 27, 45], 4, "prev")).toBeNull();
    expect(findNextAnomalyDay([4, 12, 27, 45], 45, "next")).toBeNull();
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
