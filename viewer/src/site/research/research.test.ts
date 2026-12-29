import { describe, expect, it, vi } from "vitest";
import registryJson from "../../../public/corpus/bench-registry.json";
import type { BenchLensSlice, BenchRegistry } from "../../bench/registry";
import { FLAGSHIP_FINDINGS } from "../../prototype/research/findings-catalog";
import { figureSpot } from "./city-map";
import { LENSES, compact, gini, lensMetrics, parseLens } from "./lenses";
import { MAP_H, MAP_W, buildingsPerPlot, cityPlan, contains } from "./plan";
import { pickable, readView, runLabel, sceneOf, viewQuery } from "./runs";
import { edges, lensSeries, readDay, topTwoShare, type DetailSlice } from "./slice";
import { StallError, createStageSync, presentedScene, trackAt, type StageTarget } from "./stage-sync";
import { nearestStill, stillsOf } from "./stills";
import { apart, corridorCount, figuresOf, goodName, routeCount, tagOf } from "./marks";
import { loadsOf } from "./trade-arcs";
import { fitCamera, tradeOf } from "../research-stage-boot";

const { runs } = registryJson as unknown as BenchRegistry;
// The project has no Node types, so this names the few calls that the tests make.
const { getBuiltinModule } = (globalThis as unknown as { process: { getBuiltinModule: (id: string) => unknown } }).process;
const fs = getBuiltinModule("node:fs") as {
  readFileSync(file: string, encoding: "utf8"): string;
  existsSync(file: string): boolean;
  statSync(file: string): { isFile(): boolean };
  readdirSync(dir: string): string[];
};
const path = getBuiltinModule("node:path") as Record<"resolve" | "join" | "dirname" | "relative", (...parts: string[]) => string>;
const root = path.resolve((import.meta as unknown as { dirname: string }).dirname, "../../..");
const DASH = new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`);
const slice = (id: string): DetailSlice =>
  JSON.parse(fs.readFileSync(path.join(root, "public/corpus/lens/detail", `${id}.json`), "utf8"));

/** Every module that the page loads, with type-only imports left out because they are erased. */
function reachable(entry: string): Set<string> {
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    if (!/\.tsx?$/.test(file)) return;
    const source = fs.readFileSync(file, "utf8");
    for (const [, clause, name] of source.matchAll(/(?:^|\n)\s*(?:import|export)\s+([^;]*?\bfrom\s*)?["']([^"']+)["']/g)) {
      if (clause?.startsWith("type ")) continue;
      if (!name!.startsWith(".")) {
        seen.add(name!);
        continue;
      }
      const base = path.resolve(path.dirname(file), name!);
      const hit = [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")]
        .find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
      if (!hit) throw new Error(`${file} imports ${name}, which does not exist`);
      visit(hit);
    }
  };
  visit(entry);
  return seen;
}

/** A stage with loads and pictures that the test finishes by hand. */
function handStage(stallMs?: number) {
  const loads: { target: StageTarget; signal: AbortSignal; done: (frame: string) => void; fail: (e: Error) => void }[] = [];
  const frames: (() => void)[] = [];
  const log: string[] = [];
  const name = (t: StageTarget) => `${t.runId}:${t.day}`;
  const sync = createStageSync<StageTarget, string>({
    load: (target, signal) =>
      new Promise((done, fail) => {
        loads.push({ target, signal, done, fail });
        signal.addEventListener("abort", () => fail(new Error("aborted")));
      }),
    draw: (t, frame) => void log.push(`draw ${name(t)} ${frame}`),
    onShown: (t) => void log.push(`shown ${name(t)}`),
    onError: (t, e) => void log.push(`${e instanceof StallError ? "stall" : "error"} ${name(t)}`),
    nextFrame: (run) => void frames.push(run),
    stallMs,
  });
  const settle = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  return { sync, loads, frames, log, settle };
}

describe("day of the 3D city", () => {
  it("shows a day only after its picture, and drops an older request that arrives late", async () => {
    const { sync, loads, log, settle } = handStage();
    sync.show({ runId: "a", day: 7 });
    sync.show({ runId: "b", day: 3 });
    expect(loads[0]!.signal.aborted).toBe(true);
    loads[0]!.done("late");
    loads[1]!.done("frame");
    await settle();
    expect(log).toEqual(["draw b:3 frame"]);
    sync.presented();
    expect(log).toEqual(["draw b:3 frame", "shown b:3"]);
    sync.presented();
    expect(log).toHaveLength(2);
  });

  it("asks for one day per animation frame in a drag, and always ends on the last one", async () => {
    const { sync, loads, frames, log, settle } = handStage();
    for (const day of [2, 3, 4, 5]) sync.show({ runId: "a", day }, true);
    expect([loads.length, frames.length]).toEqual([0, 1]);
    frames[0]!();
    expect(loads.map((l) => l.target.day)).toEqual([5]);
    loads[0]!.done("frame");
    await settle();
    // Day 5 is on its way to the screen. Later days wait for it, and only the newest of them loads.
    for (const day of [6, 7, 8]) sync.show({ runId: "a", day }, true);
    frames[1]!();
    expect(loads).toHaveLength(1);
    expect(log.at(-1)).toBe("draw a:5 frame");
    sync.presented();
    frames[2]!();
    expect(loads.map((l) => l.target.day)).toEqual([5, 8]);
    loads[1]!.done("frame");
    await settle();
    sync.presented();
    expect(log.at(-1)).toBe("shown a:8");
  });

  it("reports a missing replay and a stalled one, and still takes the frame of a slow one", async () => {
    vi.useFakeTimers();
    try {
      const { sync, loads, log, settle } = handStage(1000);
      sync.show({ runId: "a", day: 1 });
      loads[0]!.fail(new Error("HTTP 404"));
      await settle();
      expect(log).toEqual(["error a:1"]);
      sync.show({ runId: "b", day: 1 });
      vi.advanceTimersByTime(900);
      sync.alive();
      vi.advanceTimersByTime(900);
      expect(log).toHaveLength(1);
      vi.advanceTimersByTime(200);
      expect(log.at(-1)).toBe("stall b:1");
      loads[1]!.done("frame");
      await settle();
      sync.presented();
      expect(log.at(-1)).toBe("shown b:1");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the date, the figures and the dive on the city on the screen while a shorter run loads", async () => {
    const days: Record<string, number> = { capability: 100, boundaries: 40 };
    const { sync, loads, settle } = handStage();
    let shown: StageTarget | null = null;
    // The page keeps what `onShown` reports. This wraps the hand stage so the test sees the same.
    const shownOf = () => shown && { ...shown, lens: "policies" as const };
    const sceneNow = (requested: StageTarget) => presentedScene<string>({
      requested: { ...requested, lens: "trade" },
      requestedDays: days[requested.runId]!,
      shown: shownOf(),
      shownDays: shown ? days[shown.runId] : null,
      flat: false,
    });
    const check = (requested: StageTarget) => {
      const scene = sceneNow(requested);
      expect(scene.day).toBeGreaterThanOrEqual(1);
      expect(scene.day).toBeLessThanOrEqual(scene.days);
      expect(scene.days).toBe(days[scene.runId]);
      const pos = parseFloat(trackAt(scene.day, scene.days));
      expect(pos).toBeGreaterThanOrEqual(0);
      expect(pos).toBeLessThanOrEqual(100);
      if (scene.dive) expect(scene.dive).toEqual({ runId: scene.runId, day: scene.day, lens: scene.lens });
      return scene;
    };

    // Day 100 of the long run stands on the screen.
    const first = { runId: "capability", day: 100 };
    sync.show(first);
    loads[0]!.done("frame");
    await settle();
    sync.presented();
    shown = first;
    expect(check(first)).toMatchObject({ runId: "capability", day: 100, days: 100, pending: false, dive: { runId: "capability", day: 100 } });

    // The visitor opens the 40-day run. Its replay is slow, so the old city stays.
    const next = { runId: "boundaries", day: 40 };
    sync.show(next);
    const waiting = check(next);
    expect(waiting).toMatchObject({ runId: "capability", day: 100, days: 100, pending: true, dive: null });

    // Only the presented frame moves the readouts to the new run.
    loads[1]!.done("frame");
    await settle();
    expect(check(next).pending).toBe(true);
    sync.presented();
    shown = next;
    expect(check(next)).toMatchObject({ runId: "boundaries", day: 40, days: 40, pending: false, dive: { runId: "boundaries", day: 40, lens: "policies" } });

    // A stale report of a day past the end is clamped, and the track never overflows.
    shown = { runId: "boundaries", day: 100 };
    expect(check(next)).toMatchObject({ day: 40, days: 40 });
    expect(trackAt(100, 40)).toBe("100%");
    expect(trackAt(-5, 40)).toBe("0%");
  });

  it("opens nothing in Explore before the first city stands, and the drawn plan follows the request at once", () => {
    const requested = { runId: "boundaries", day: 70, lens: "city" };
    expect(presentedScene({ requested, requestedDays: 40, shown: null, shownDays: null, flat: false })).toMatchObject({ day: 40, pending: true, dive: null });
    expect(presentedScene({ requested, requestedDays: 40, shown: null, shownDays: null, flat: true })).toMatchObject({ day: 40, pending: false, dive: { runId: "boundaries", day: 40 } });
  });
});

describe("Research page", () => {
  it("never reaches Three.js or the 3D viewer from editorial /research or without the stage", () => {
    const editorialFiles = [...reachable(path.join(root, "src/site/research/index.tsx"))].map((f) => path.relative(root, f).replace(/\\/g, "/"));
    expect(editorialFiles.length).toBeGreaterThan(5);
    const editorialHeavy = editorialFiles.filter((f) => /research-stage-boot|research-explorer|three|prototype\/(?:scene|index|architecture|motion|run-adapter|hud-model|types)\b/.test(f));
    expect(editorialHeavy).toEqual([]);
    const files = [...reachable(path.join(root, "src/site/research/research-explorer.tsx"))].map((f) => path.relative(root, f).replace(/\\/g, "/"));
    expect(files.length).toBeGreaterThan(8);
    const heavy = files.filter((f) => /three|prototype\/(?:scene|index|architecture|motion|run-adapter|hud-model|types)\b/.test(f));
    expect(heavy).toEqual([]);
    const stage = [...reachable(path.join(root, "src/site/research-stage-boot.ts"))].map((f) => path.relative(root, f).replace(/\\/g, "/"));
    expect(stage).toContain("src/prototype/scene.ts");
    expect(stage.filter((f) => f === "src/prototype/index.tsx")).toEqual([]);
    const importers = [...reachable(path.join(root, "src/site/index.tsx")), ...files.map((f) => path.join(root, f))]
      .filter((f) => /\.tsx?$/.test(f) && fs.existsSync(f) && /research-stage-boot"\)/.test(fs.readFileSync(f, "utf8")));
    expect(new Set(importers.map((f) => path.relative(root, f).replace(/\\/g, "/")))).toEqual(new Set(["src/site/research/research-explorer.tsx"]));
    for (const f of fs.readdirSync(path.join(root, "src/site/research"))) {
      expect(fs.readFileSync(path.join(root, "src/site/research", f), "utf8"), f).not.toMatch(DASH);
    }
  });

  it("has a slice for every run that agrees with the registry and with the city totals", () => {
    for (const run of runs) {
      const s = slice(run.id);
      const totals: BenchLensSlice = JSON.parse(fs.readFileSync(path.join(root, "public", run.lensSlicePath!), "utf8"));
      expect(s.id).toBe(run.id);
      expect(s.seats, run.id).toHaveLength(run.seats);
      expect(s.days, run.id).toHaveLength(run.days);
      expect(s.score.at(-1), run.id).toBe(run.activeScore);
      const perDay = (rows: readonly (readonly number[])[]) => s.days.map((_, d) => rows.reduce((n, row) => n + row[d]!, 0));
      expect(perDay(s.fired), run.id).toEqual(totals.firings);
      expect(perDay(s.refused), run.id).toEqual(totals.refusals);
      expect(s.days.map((_, d) => s.awake.filter((row) => row[d] === "1").length), run.id).toEqual(totals.awake);
      const last = readDay(s, run.days);
      expect(gini(last.seats.map((seat) => seat.wealth)), run.id).toBeCloseTo(totals.gini.at(-1)!, 2);
      for (const rows of [last.trade, last.links, last.direct]) {
        for (const e of rows) {
          expect(e.from).not.toBe(e.to);
          expect(Math.max(e.from, e.to)).toBeLessThan(run.seats + 2);
        }
      }
    }
  }, 60_000);

  it("opens each finding on its exact run, day and lens", () => {
    for (const f of FLAGSHIP_FINDINGS) {
      const scene = sceneOf(f);
      expect(scene).toEqual({ finding: f.id, runId: f.runId, day: f.day, lens: f.lens });
      const run = runs.find((r) => r.id === f.runId)!;
      expect(f.day).toBeLessThanOrEqual(run.days);
      if (f.compareRunId) expect(runs.some((r) => r.id === f.compareRunId)).toBe(true);
      const still = nearestStill(stillsOf(f.runId), f.day)!;
      expect(still.day, f.id).toBe(f.day);
      expect(fs.existsSync(path.join(root, "public/corpus/stills", `${f.runId}-d${f.day}.webp`)), f.id).toBe(true);
      expect(still.seats).toHaveLength(run.seats);
      for (const [x, y] of [...still.seats, still.citadel]) {
        expect(x > 0 && x < MAP_W && y > 0 && y < MAP_H, f.id).toBe(true);
      }
    }
    expect(stillsOf("neon-solo-01-a")).toEqual([]);
    expect(nearestStill([], 5)).toBeNull();
  });

  it("reports three numbers for each lens on real days", () => {
    const early = readDay(slice("opus56-castle-n20-01"), 1);
    const late = readDay(slice("opus56-castle-n20-01"), 100);
    for (const { id } of LENSES) {
      for (const view of [early, late]) {
        const metrics = lensMetrics(view, id);
        expect(metrics, id).toHaveLength(3);
        for (const m of metrics) expect(m.value, `${id} ${m.label}`).not.toMatch(/NaN|Infinity|undefined/);
      }
      const { whole, part } = lensSeries(slice("opus56-castle-n20-01"), id);
      expect(whole).toHaveLength(100);
      part?.forEach((v, i) => expect(v).toBeLessThanOrEqual(whole[i]!));
    }
    expect(lensMetrics(late, "score")[0]!.value).toBe("6.18M");
    expect(lensMetrics(late, "city")[1]!.value).toBe("7 of 8");
    expect(late.seats.reduce((n, s) => n + s.share, 0)).toBeCloseTo(1, 6);
  });

  it("gives every run of a model its own name and separates pilots", () => {
    for (const model of new Set(runs.map((r) => r.model))) {
      const labels = pickable(runs, model, "all").map(runLabel);
      expect(new Set(labels).size, model).toBe(labels.length);
    }
    expect(pickable(runs, "all", "all")).toHaveLength(runs.length);
    expect(pickable(runs, "all", "pilot").every((r) => r.kind === "pilot")).toBe(true);
    expect(pickable(runs, "all", "corpus").length + pickable(runs, "all", "pilot").length).toBe(runs.length);
  });

  it("keeps a view through its link", () => {
    const scene = sceneOf(FLAGSHIP_FINDINGS[3]!);
    expect(viewQuery(scene)).toBe("finding=boundaries");
    for (const v of [
      scene,
      { ...scene, day: 12, lens: "awake" as const },
      { ...scene, runId: FLAGSHIP_FINDINGS[3]!.compareRunId! },
      { finding: null, runId: "neon-solo-01-a", day: 7, lens: "score" as const },
    ]) expect(readView(viewQuery(v))).toEqual(v);
    expect(readView("")).toBeNull();
    expect(readView("finding=nope")).toBeNull();
    expect(readView("finding=team-scaling")).toEqual(sceneOf(FLAGSHIP_FINDINGS[0]!));
    expect(readView("run=x&day=abc&lens=comms")).toEqual({ finding: null, runId: "x", day: 100, lens: "signals" });
    expect(parseLens("Ownership")).toBe("agents");
    expect(parseLens("custom")).toBeNull();
  });

  it("marks blocked orders, dated rules and rules that ran in their sleep", () => {
    const { seats } = readDay(slice("astra-castle-n20-02"), 60);
    const said = (lens: (typeof LENSES)[number]["id"]) => seats.map((s) => tagOf(s, lens)?.[0]).filter(Boolean);
    expect(said("agents")).toHaveLength(20);
    expect(said("policies")).toHaveLength(seats.filter((s) => s.dated).length);
    expect(said("trade")).toHaveLength(seats.filter((s) => s.refused).length);
    expect(said("awake")).toHaveLength(seats.filter((s) => !s.awake && s.fired).length);
    expect(said("awake").length).toBeGreaterThan(0);
    expect([said("city"), said("signals")]).toEqual([[], []]);
  });

  it("keeps marks from covering each other, the most important first", () => {
    const [a, b, c] = [{ x: 100, y: 100 }, { x: 130, y: 110 }, { x: 100, y: 130 }];
    expect(apart([a, b, c])).toEqual([a, c]);
    expect(apart([a, b, c], 20, 5)).toEqual([a, b, c]);
  });

  it("writes the figures of Economy clear of each other and of the landmark names", () => {
    const rich = { id: "Agent-1", x: 100, y: 100, wealth: 900 };
    const near = { id: "Agent-2", x: 148, y: 110, wealth: 500 };
    const under = { id: "Agent-3", x: 230, y: 300, wealth: 800 };
    const citadel = { x: 194, y: 282, width: 126, height: 22 };
    const ids = (named: string | null, phone: boolean) => figuresOf([near, under, rich], [citadel], named, phone).map((c) => c.id);
    expect(ids(null, true)).toEqual(["Agent-1"]);
    expect(ids("Agent-2", true)).toEqual(["Agent-2"]);
    expect(ids(null, false)).toEqual(["Agent-1", "Agent-2"]);
    expect(figuresOf([under], [], null, true)).toEqual([under]);
  });

  it("opens Policies on the strongest dependencies, with the whole web and a chosen agent one click away", () => {
    const boot = fs.readFileSync(path.join(root, "src/site/research-stage-boot.ts"), "utf8");
    // The 20-agent web stays out of the first picture of Policies.
    expect(boot).toMatch(/lens === "policies" \? \{[^}]*flows\(StageFlowFlag\.ME_DIALS, allPolicyRoutes\)/);
    expect(boot).toMatch(/let allPolicyRoutes = false;/);
    expect(routeCount({ shown: 10, total: 186 }, false, null)).toEqual({ text: "Showing 10 of 186 dependencies", toggle: "Show all" });
    expect(routeCount({ shown: 186, total: 186 }, true, null)).toEqual({ text: "Showing 186 of 186 dependencies", toggle: "Top only" });
    expect(routeCount({ shown: 7, total: 7 }, true, "Agent-3")).toEqual({ text: "7 dependencies of Agent-3", toggle: null });
    // A small web fits in full, so there is nothing to switch.
    expect(routeCount({ shown: 4, total: 4 }, false, null)).toBeNull();
    expect(routeCount({ shown: 0, total: 0 }, false, null)).toBeNull();
  });

  it("adds up loads by pair and sender kind, without coin", () => {
    const cart = (fromSeat: string, toSeat: string, by: string, good: string, qty: number) => ({ fromSeat, toSeat, by, good, qty });
    const carts = [cart("A", "B", "hand", "grain", 3), cart("A", "B", "hand", "bread", 4), cart("A", "B", "policy", "grain", 9), cart("B", "C", "hand", "Coin", 50), cart("C", "C", "hand", "grain", 1)];
    const frame = { carts } as unknown as Parameters<typeof loadsOf>[0];
    expect(loadsOf(frame)).toEqual([
      { from: "A", to: "B", rule: true, amount: 9 },
      { from: "A", to: "B", rule: false, amount: 7 },
    ]);
    expect(loadsOf(frame, "C")).toEqual([]);
  });

  it("draws Trade as the road corridors of Explore, one color for each good, with a key of the goods", () => {
    const boot = fs.readFileSync(path.join(root, "src/site/research-stage-boot.ts"), "utf8");
    // The renderer's own Trade view, not arcs drawn over the city by this page.
    expect(boot).toMatch(/trade: \{ view: "trade"/);
    expect(boot).not.toMatch(/trade-arcs/);
    const motion = fs.readFileSync(path.join(root, "src/prototype/motion.ts"), "utf8");
    expect(motion).not.toMatch(/setFlowOpacity\?\.\(conduitView === "trade" \? 0\.2/);

    const cart = (fromSeat: string, toSeat: string, good: string, qty: number) => ({ fromSeat, toSeat, good, qty });
    const carts = [cart("A", "B", "grain", 3), cart("A", "B", "grain", 4), cart("B", "C", "cloth", 9), cart("C", "A", "wine", 2)];
    const frame = { carts } as unknown as Parameters<typeof tradeOf>[0];
    const all = tradeOf(frame);
    expect(all.lines).toEqual({ shown: 3, total: 3 });
    expect(all.goods.map((g) => [g.good, g.amount])).toEqual([["cloth", 9], ["grain", 7], ["wine", 2]]);
    // Each good keeps the color of its corridors, and no two of these share one.
    expect(all.goods.every((g) => /^#[0-9a-f]{6}$/.test(g.color))).toBe(true);
    expect(new Set(all.goods.map((g) => g.color)).size).toBe(3);
    expect(tradeOf(frame, "C").goods.map((g) => g.good)).toEqual(["cloth", "wine"]);
    // A busy day shows its heaviest corridors, and the key says so.
    const busy = { carts: Array.from({ length: 40 }, (_, i) => cart(`S${i}`, "T", "bread", i + 1)) } as unknown as Parameters<typeof tradeOf>[0];
    expect(tradeOf(busy).lines).toEqual({ shown: 28, total: 40 });
    expect(corridorCount({ shown: 28, total: 40 }, null)).toBe("28 heaviest of 40 corridors");
    expect(corridorCount({ shown: 28, total: 40 }, "Agent-3")).toBeNull();
    expect(corridorCount({ shown: 3, total: 3 }, null)).toBeNull();
    expect(goodName("furniture")).toBe("Furniture");
  });

  it("folds the view settings into a 54px strip of icons behind a thin gold line, and unfolds them to 260px", () => {
    const page = fs.readFileSync(path.join(root, "src/site/research/research-explorer.tsx"), "utf8");
    const css = fs.readFileSync(path.join(root, "src/site/research/research.css"), "utf8");
    const panels = fs.readFileSync(path.join(root, "src/site/research/panels.tsx"), "utf8");
    // Folded unless the visitor left it open before a dive.
    expect(page).toMatch(/useState\(opened\?\.right \?\? false\)/);
    expect(page).toMatch(/<Rail open=\{right\} setOpen=\{setRight\}>/);
    expect(css).toMatch(/--rv-rail: 54px;/);
    expect(css).toMatch(/--rv-drawer: 260px;/);
    expect(css).toMatch(/\.rv-rail-in \{[^}]*border-left: 1px solid rgba\(240, 180, 96, 0\.45\);/);
    // The column keeps its width, so the city never resizes while the panel moves.
    expect(css).toMatch(/grid-template: "left stage right" minmax\(0, 1fr\) "time time time" auto \/ auto minmax\(0, 1fr\) var\(--rv-rail\);/);
    expect(css).toMatch(/\.rv-rail-in \{[^}]*position: absolute;/);
    // Each folded icon names itself in a pill beside it, on hover and on keyboard focus.
    expect(css).toMatch(/\.rv-rail\[data-open="false"\] :is\(\.rv-rail-toggle, \.rv-lenses button, \.rv-reset, \.rv-dive\):is\(:hover, :focus-visible\) > span/);
    expect(panels).toMatch(/aria-expanded=\{open\}/);
    expect(panels).toMatch(/e\.key !== "Escape"/);
    // Every lens keeps a written name for a screen reader, folded or not.
    expect(LENSES.every((l) => l.label.length > 0)).toBe(true);
  });

  it("starts the 3D city as the page draws, without speculative neighboring-finding downloads", () => {
    const page = fs.readFileSync(path.join(root, "src/site/research/research-explorer.tsx"), "utf8");
    expect(page).toMatch(/const stageBoot = useMemo\(loadStage, \[\]\);/);
    expect(page).not.toMatch(/prefetchStageDay\(next\.run\.id, next\.run\.packPath, next\.day\)/);
  });

  it("fits every district into the picture on a wide and on a tall canvas", () => {
    const places = [[-220, 2, -180], [240, 2, 60], [30, 80, -20], [-90, 2, 210]] as const;
    for (const aspect of [2.1, 1.12, 0.64]) {
      const { target, distance, pitchDeg, yawDeg } = fitCamera(places, aspect);
      const [p, w] = [(pitchDeg * Math.PI) / 180, (yawDeg * Math.PI) / 180];
      const half = Math.tan((21 * Math.PI) / 180);
      const seen = places.map(([x, y, z]) => {
        const [dx, dz] = [x - target[0], z - target[2]];
        const [right, near] = [dx * Math.cos(w) - dz * Math.sin(w), dx * Math.sin(w) + dz * Math.cos(w)];
        const depth = distance - near * Math.cos(p) - y * Math.sin(p);
        return [right / depth / (half * aspect), (y * Math.cos(p) - near * Math.sin(p)) / depth / half] as const;
      });
      expect(Math.max(...seen.flat().map(Math.abs)), `aspect ${aspect}`).toBeLessThan(1);
      // Close enough to use the picture.
      expect(Math.max(...seen.flat().map(Math.abs)), `aspect ${aspect}`).toBeGreaterThan(0.6);
    }
  });

  it("draws a plan where parcels keep apart and hold their buildings", () => {
    for (const n of new Set(runs.map((r) => r.seats))) {
      const plan = cityPlan(n);
      expect(plan.parcels).toHaveLength(n);
      plan.parcels.forEach((p, i) => {
        expect(contains(p.shape, ...p.center), `${n} agents, parcel ${i + 1}`).toBe(true);
        expect(p.slots.length, `${n} agents, parcel ${i + 1}`).toBeGreaterThan(20);
        expect(contains(p.shape, ...plan.citadel)).toBe(false);
        for (const s of p.slots) {
          expect(contains(p.shape, s.x, s.y)).toBe(true);
          plan.parcels.forEach((q, j) => j !== i && expect(contains(q.shape, s.x, s.y)).toBe(false));
        }
      });
      expect(cityPlan(n)).toBe(plan);
    }
    const plan = cityPlan(2);
    const [a, b] = plan.parcels.map((p) => p.slots.length) as [number, number];
    expect(buildingsPerPlot(plan, [a, b])).toBe(1);
    expect(buildingsPerPlot(plan, [a * 3, 1])).toBe(5);
    expect(buildingsPerPlot(plan, [a * 40, 1])).toBe(50);
  });

  it("moves the figure of a column off its neighbours", () => {
    expect(figureSpot([300, 300], 50, []).anchor).toBe("middle");
    const above = { at: [300, 225] as const, height: 30 };
    expect(figureSpot([300, 300], 50, [above]).anchor).toBe("start");
    expect(figureSpot([300, 300], 50, [above, { at: [360, 250] as const, height: 30 }]).anchor).toBe("end");
  });

  it("keeps editorial /research wired to all 7 flagship findings and exports ResearchExplorerView", () => {
    const editorial = fs.readFileSync(path.join(root, "src/site/research/index.tsx"), "utf8");
    const explorer = fs.readFileSync(path.join(root, "src/site/research/research-explorer.tsx"), "utf8");
    const charts = fs.readFileSync(path.join(root, "src/site/research/finding-charts.tsx"), "utf8");
    expect(editorial).toMatch(/export function ResearchView\(/);
    expect(editorial).toMatch(/mode:\s*"research"/);
    expect(editorial).toMatch(/FindingChart/);
    expect(explorer).toMatch(/export function ResearchExplorerView\(/);
    expect(explorer).toMatch(/onBackToHub/);
    for (const f of FLAGSHIP_FINDINGS) expect(charts, f.id).toContain(`case "${f.id}":`);
  });

  it("formats small helpers", () => {
    expect([848, 24_631, 6_182_851, 851_682_811].map(compact)).toEqual(["848", "24.6K", "6.18M", "852M"]);
    expect(edges([1, 2, 1, 5, 3, 4, 0, 6])).toEqual([
      { from: 1, to: 2, tag: true, amount: 5 },
      { from: 3, to: 4, tag: false, amount: 6 },
    ]);
    expect(topTwoShare([5, 3, 2])).toBeCloseTo(0.8);
    expect(topTwoShare([0, 0])).toBe(0);
    expect(gini([1, 1, 1])).toBeCloseTo(0);
  });
});
