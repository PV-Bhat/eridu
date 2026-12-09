import { describe, expect, it } from "vitest";
import {
  buildAgentLaunchBrief,
  buildExperimentCliCommand,
  buildForkExperimentConfig,
  defaultExperimentConfig,
  estimateExperimentCost,
  fetchLiveRunTail,
  fetchRunnerCapabilities,
  formatPaceAndEta,
  incrementSeedValue,
  quoteShellArg,
  SANDBOX_RUN_ID_RE,
  sanitizeRunSlug,
  startAfterlifeJob,
  startSandboxJob,
  STATIC_FALLBACK_CAPABILITIES,
  STUDIO_PRESETS,
  suggestRunSlug,
  validateRunId,
  type ExperimentConfig,
} from "../src/prototype/run-studio";

describe("run-studio slug generation & validation", () => {
  it("enforces sandbox-<slug> runner regex on sandbox_bot mode", () => {
    const slug = sanitizeRunSlug("My Cool City!! #1", true);
    expect(slug).toBe("sandbox-my-cool-city-1");
    expect(SANDBOX_RUN_ID_RE.test(slug)).toBe(true);

    const shortSlug = sanitizeRunSlug("a", true);
    expect(SANDBOX_RUN_ID_RE.test(shortSlug)).toBe(true);
  });

  it("avoids collisions with existing catalog runs deterministically", () => {
    const baseCfg: Pick<ExperimentConfig, "mode" | "bot" | "model" | "seats" | "days" | "seed" | "rulesPreset"> = {
      mode: "sandbox_bot",
      bot: "steward",
      model: "gemini-3-flash-preview",
      seats: 10,
      days: 40,
      seed: "42",
      rulesPreset: "castle",
    };
    const first = suggestRunSlug(baseCfg, []);
    expect(SANDBOX_RUN_ID_RE.test(first)).toBe(true);

    const second = suggestRunSlug(baseCfg, [first]);
    expect(second).not.toBe(first);
    expect(second).toMatch(/-2$/);
    expect(SANDBOX_RUN_ID_RE.test(second)).toBe(true);
  });

  it("rejects existing run collisions and malformed sandbox run IDs", () => {
    const badPrefix = validateRunId("classic-castle-01", "sandbox_bot", []);
    expect(badPrefix.valid).toBe(false);
    expect(badPrefix.collision).toBe(false);

    const dup = validateRunId("sandbox-steward-n10", "sandbox_bot", ["sandbox-steward-n10"]);
    expect(dup.valid).toBe(false);
    expect(dup.collision).toBe(true);

    const good = validateRunId("sandbox-steward-n10", "sandbox_bot", ["sandbox-other"]);
    expect(good.valid).toBe(true);
    expect(good.reason).toBeNull();
  });
});

describe("run-studio pre-flight cost & governance estimator", () => {
  it("reports zero wakes and zero API keys for sandbox_bot", () => {
    const est = estimateExperimentCost({
      mode: "sandbox_bot",
      model: "gemini-3-flash-preview",
      effort: "medium",
      seats: 10,
      days: 40,
    });
    expect(est.apiKeyRequired).toBe(false);
    expect(est.expectedWakes).toBe(0);
    expect(est.worstCaseCalls).toBe(0);
    expect(est.approvalStatus).toBe("zero_key");
  });

  it("distinguishes Terra pre-approved smoke tests from owner-approved runs", () => {
    const terraOk = estimateExperimentCost({
      mode: "llm_classic",
      model: "gemini-3-flash-preview",
      effort: "low",
      seats: 10,
      days: 6,
    });
    expect(terraOk.apiKeyRequired).toBe(true);
    expect(terraOk.approvalStatus).toBe("terra_preapproved");

    const overCap = estimateExperimentCost({
      mode: "llm_classic",
      model: "gemini-3-flash-preview",
      effort: "medium",
      seats: 10,
      days: 100,
    });
    expect(overCap.approvalStatus).toBe("owner_approval_required");

    const frontier = estimateExperimentCost({
      mode: "llm_classic",
      model: "claude-opus-5-5",
      effort: "medium",
      seats: 5,
      days: 6,
    });
    expect(frontier.approvalStatus).toBe("owner_approval_required");
  });
});

describe("run-studio CLI & Agent Launch Brief builders", () => {
  it("quotes shell arguments safely when spaces or metacharacters are present", () => {
    expect(quoteShellArg("runs/sandbox-city-01")).toBe("runs/sandbox-city-01");
    expect(quoteShellArg("Approved by Pruthvi ($10 cap)")).toBe('"Approved by Pruthvi (\\$10 cap)"');
  });

  it("builds exact CLI commands for all 3 modes", () => {
    const sandboxCfg = defaultExperimentConfig([], {
      mode: "sandbox_bot",
      bot: "builder",
      seats: 10,
      days: 30,
      seed: "77",
      rulesPreset: "castle",
      runId: "sandbox-builder-77",
    });
    const sandboxCli = buildExperimentCliCommand(sandboxCfg);
    expect(sandboxCli.primaryCommand).toContain("python tools/sandbox_run.py");
    expect(sandboxCli.primaryCommand).toContain("--out runs/sandbox-builder-77");
    expect(sandboxCli.primaryCommand).toContain("--bot builder");
    expect(sandboxCli.primaryCommand).toContain("--seats 10 --days 30 --seed 77 --preset castle");

    const classicCfg = defaultExperimentConfig([], {
      mode: "llm_classic",
      model: "gemini-3-flash-preview",
      effort: "medium",
      seats: 10,
      days: 100,
      seed: "01",
      rulesPreset: "castle",
      runId: "flash-castle-n10-01",
      ownerApprovalNote: "Approved for Cycle 5",
    });
    const classicCli = buildExperimentCliCommand(classicCfg);
    expect(classicCli.primaryCommand).toContain("python tools/run_game.py");
    expect(classicCli.primaryCommand).toContain("--model gemini-3-flash-preview@medium");
    expect(classicCli.primaryCommand).toContain('--owner-approved "Approved for Cycle 5"');
    expect(classicCli.liveExportCommand).toContain("python tools/live_export.py --run runs/flash-castle-n10-01");
    expect(classicCli.afterlifeCommand).toContain("python tools/machine_only.py --run runs/flash-castle-n10-01 --to 400");

    const coopCfg = defaultExperimentConfig([], {
      mode: "llm_coop_prompt",
      model: "claude-opus-5-5",
      effort: "high",
      seats: 10,
      days: 100,
      seed: "01",
      rulesPreset: "castle",
      runId: "opus-coop-n10-01",
      liveExportEvery: 45,
    });
    const coopCli = buildExperimentCliCommand(coopCfg);
    expect(coopCli.primaryCommand).toContain("python tools/run_opus_prompt_exp.py");
    expect(coopCli.primaryCommand).toContain("--model claude-opus-5-5@high");
    expect(coopCli.primaryCommand).toContain("--workers 10 --live-export-every 45");
  });

  it("builds a complete Agent Launch Brief with deep link and baseline reference", () => {
    const cfg = defaultExperimentConfig([], {
      mode: "llm_classic",
      model: "gpt-5.4",
      effort: "medium",
      seats: 10,
      days: 100,
      seed: "02",
      rulesPreset: "castle",
      runId: "gpt54-castle-n10-02",
      baselineRunName: "gpt-5.4-castle-n10-01",
    });
    const brief = buildAgentLaunchBrief(cfg, "http://localhost:5173/");
    expect(brief).toContain("gpt54-castle-n10-02");
    expect(brief).toContain("python tools/run_game.py");
    expect(brief).toContain("python tools/live_export.py");
    expect(brief).toContain("http://localhost:5173/?run=gpt54-castle-n10-02");
    expect(brief).toContain("gpt-5.4-castle-n10-01");
  });
});

describe("run-studio runner API client helpers", () => {
  it("falls back cleanly on static-host HTTP 404 without throwing", async () => {
    const mock404 = (async () => new Response("Not Found", { status: 404 })) as unknown as typeof fetch;
    const caps = await fetchRunnerCapabilities(mock404);
    expect(caps).toEqual(STATIC_FALLBACK_CAPABILITIES);
    expect(caps.localRunner).toBe(false);
  });

  it("parses localhost HTTP 200 capabilities accurately", async () => {
    const mock200 = (async () =>
      new Response(
        JSON.stringify({
          localRunner: true,
          privateMode: false,
          pythonAvailable: true,
          activeLiveRuns: 1,
          maxSeats: 20,
          presets: ["castle", "machines"],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )) as unknown as typeof fetch;
    const caps = await fetchRunnerCapabilities(mock200);
    expect(caps.localRunner).toBe(true);
    expect(caps.pythonAvailable).toBe(true);
    expect(caps.activeLiveRuns).toBe(1);
    expect(caps.presets).toEqual(["castle", "machines"]);
  });

  it("returns structured error message when startSandboxJob is rejected", async () => {
    const mock409 = (async () =>
      new Response(JSON.stringify({ error: "Run ID already exists." }), {
        status: 409,
        headers: { "Content-Type": "application/json" },
      })) as unknown as typeof fetch;
    const res = await startSandboxJob(
      {
        runId: "sandbox-dup",
        mode: "sandbox_bot",
        bot: "steward",
        seats: 10,
        days: 40,
        seed: "42",
        preset: "castle",
      },
      mock409,
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error).toBe("Run ID already exists.");
    }
  });

  it("fetches /api/live-tail cleanly on localhost 200 with pace/ETA and returns null on static 404", async () => {
    const mock200 = (async () =>
      new Response(
        JSON.stringify({
          run: "astra-castle-n20-02",
          source: "astra-castle-n20-02.log",
          lines: ["Day 74 score=751200"],
          heartbeat: { day: 74, seats: 20, freeRamGb: 18.4 },
          paceSecPerDay: 92,
          etaSeconds: 2392,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      )) as unknown as typeof fetch;
    const tail = await fetchLiveRunTail("astra-castle-n20-02", mock200);
    expect(tail).not.toBeNull();
    expect(tail?.lines).toEqual(["Day 74 score=751200"]);
    expect(tail?.heartbeat?.day).toBe(74);
    expect(tail?.paceSecPerDay).toBe(92);
    expect(tail?.etaSeconds).toBe(2392);
    expect(formatPaceAndEta(tail?.paceSecPerDay, tail?.etaSeconds)).toBe("1.5m/d · ETA 40m");
    expect(formatPaceAndEta(14, 180)).toBe("14s/d · ETA 3m");
    expect(formatPaceAndEta(null, null)).toBeNull();

    const mock404 = (async () => new Response("Not Found", { status: 404 })) as unknown as typeof fetch;
    expect(await fetchLiveRunTail("astra-castle-n20-02", mock404)).toBeNull();
  });

  it("handles startAfterlifeJob 201 success and 409 error cleanly", async () => {
    const mock201 = (async () =>
      new Response(
        JSON.stringify({
          job: {
            id: "aft-1",
            runId: "fable-castle-n10-01",
            mode: "afterlife",
            days: 400,
            committedDays: 100,
            status: "running",
            startedAt: "2026-12-10T00:00:00Z",
            updatedAt: "2026-12-10T00:00:01Z",
            logs: [],
          },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      )) as unknown as typeof fetch;
    const okRes = await startAfterlifeJob("fable-castle-n10-01", 400, mock201);
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.job.mode).toBe("afterlife");
      expect(okRes.job.days).toBe(400);
    }

    const mock409 = (async () =>
      new Response(JSON.stringify({ error: "Afterlife already exists." }), { status: 409 })) as unknown as typeof fetch;
    const errRes = await startAfterlifeJob("fable-castle-n10-01", 400, mock409);
    expect(errRes.ok).toBe(false);
    if (!errRes.ok) expect(errRes.error).toBe("Afterlife already exists.");
  });
});

describe("run-studio Cycle 6 fork-active-city & preset polish (C6-AP-1)", () => {
  it("contains zero raw markdown backticks in STUDIO_PRESETS copy", () => {
    for (const preset of STUDIO_PRESETS) {
      expect(preset.summary).not.toContain("`");
      expect(preset.title).not.toContain("`");
    }
  });

  it("increments numeric and zero-padded seeds cleanly", () => {
    expect(incrementSeedValue("01")).toBe("02");
    expect(incrementSeedValue("09")).toBe("10");
    expect(incrementSeedValue("42")).toBe("43");
    expect(incrementSeedValue("seed-3")).toBe("seed-4");
    expect(incrementSeedValue(undefined)).toBe("02");
  });

  it("builds a forked LLM experiment config preserving model, N, days, and incremented seed", () => {
    const forked = buildForkExperimentConfig(
      {
        runName: "astra-castle-n20-02",
        displayTitle: "GPT-6.2 Astra",
        modelId: "gpt-6.2-astra@high",
        seats: 20,
        days: 100,
        seed: "02",
        rulesPreset: "castle",
      },
      ["astra-castle-n20-02"],
    );
    expect(forked.mode).toBe("llm_classic");
    expect(forked.model).toBe("gpt-6.2-astra");
    expect(forked.effort).toBe("high");
    expect(forked.seats).toBe(20);
    expect(forked.days).toBe(100);
    expect(forked.seed).toBe("03");
    expect(forked.baselineRunName).toBe("astra-castle-n20-02");
    expect(forked.runId).not.toBe("astra-castle-n20-02");
  });

  it("builds a valid sandbox-<slug> fork when the active city is a sandbox", () => {
    const forked = buildForkExperimentConfig(
      {
        runName: "sandbox-builder-n3-s42",
        seats: 3,
        days: 20,
        seed: "42",
        isSandbox: true,
      },
      ["sandbox-builder-n3-s42"],
    );
    expect(forked.mode).toBe("sandbox_bot");
    expect(forked.bot).toBe("builder");
    expect(forked.seed).toBe("43");
    expect(SANDBOX_RUN_ID_RE.test(forked.runId)).toBe(true);
  });
});
