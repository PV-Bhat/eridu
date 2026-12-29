import { describe, expect, it } from "vitest";
import { charterEffects, parityTable, soloEquivalents, type BenchRegistry } from "../../bench/registry";
import { HEADCOUNT_MODELS, OVERSIGHT_EVIDENCE, PROMISE_GAP } from "../../prototype/platform/headcount-bench-data";
import { COVERT_CAPTURE, FINDINGS_CATALOG, getFindingById } from "../../prototype/research/findings-catalog";
import { LAUNCH_VIDEO_URL } from "./config";
import { BEHIND, FINALE, FINDINGS, INTRO, launchFilm, lossPct, timesHelium } from "./slides";
import { BOUNDARIES, CITY, PROMISES, RECORDED_RUNS, SECRET_ORDER, STRONGER, TEAM_WORTH } from "./walk-facts";
import {
  BEACON, CURTAIN, DEEPEST, HARBOR, HORIZON, LEAD, SKYLINE, SLIDES, STAGES, cubic, curtainAt, curtainPhase, harborScale, harborSpan,
  nightAt, progressIn, shortCaption, slideAt, springTo, stagesAt, staysAt, through, toggleFocus,
} from "./walk-path";

// The project has no Node types, so this names the few calls that the tests make.
const { getBuiltinModule } = (globalThis as unknown as { process: { getBuiltinModule: (id: string) => unknown } }).process;
const fs = getBuiltinModule("node:fs") as {
  readFileSync(file: string, encoding: "utf8"): string;
};
const viewer = `${(import.meta as unknown as { dirname: string }).dirname}/../../..`;
const read = (file: string) => fs.readFileSync(`${viewer}/${file}`, "utf8");
const registry = JSON.parse(read("public/corpus/bench-registry.json")) as BenchRegistry;
const pages = [INTRO, ...FINDINGS.map((f) => f.html), FINALE];

describe("the figures in the walk", () => {
  it("counts the recorded runs and names a real city", () => {
    expect(registry.runs).toHaveLength(RECORDED_RUNS);
    expect(registry.runs.find((r) => r.id === CITY.runId)).toMatchObject({ model: CITY.model, seats: 20, days: CITY.day });
  });

  it("ranks every model with two seeds under the standard prompt", () => {
    const rows = parityTable(registry.runs, 20).filter((row) => row.framing === "standard" && row.seeds.length > 1);
    expect(TEAM_WORTH.map(({ model, value }) => [model, value.toFixed(1)])).toEqual(
      rows.sort((a, b) => b.value - a.value).map((row) => [row.model, row.value.toFixed(1)]),
    );
  });

  it("shows Opus 5.6, then Astra, then Helium last, with what each earns alone and keeps in a team", () => {
    expect(STRONGER.models.map((m) => m.model)).toEqual(["Claude Opus 5.6", "GPT-6.2 Astra", "Gemini 4 Helium"]);
    const short = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : `${Math.round(n / 1e3)}K`);
    for (const m of STRONGER.models) {
      const source = HEADCOUNT_MODELS.find((h) => h.name === m.model)!;
      expect(m.soloWealth, m.model).toBe(source.soloWealth);
      expect(m.kept, m.model).toBe(source.retention);
      expect(m.solo, m.model).toBe(short(m.soloWealth));
    }
    // The two frontier models are also in the public registry.
    for (const m of STRONGER.models.slice(0, 2)) {
      expect(short(soloEquivalents(registry.runs, { model: m.model, seats: 20 })!.soloMean), m.model).toBe(m.solo);
    }
    // Helium earns least alone and keeps the most.
    const helium = STRONGER.models.at(-1)!;
    expect(Math.max(...STRONGER.models.map((m) => m.kept))).toBe(helium.kept);
    expect(Math.min(...STRONGER.models.map((m) => m.soloWealth))).toBe(helium.soloWealth);
    expect(timesHelium).toEqual([89, 135]);
    const { html } = FINDINGS.find((f) => f.id === "capability")!;
    expect(html).toContain("<h2>Stronger AIs are not better at&nbsp;teamwork</h2>");
    expect(html).toContain("89 to 135 times");
    const at = (name: string) => html.indexOf(`<span>${name}</span>`);
    expect(at("Claude Opus 5.6")).toBeGreaterThan(0);
    expect(at("Claude Opus 5.6")).toBeLessThan(at("GPT-6.2 Astra"));
    expect(at("GPT-6.2 Astra")).toBeLessThan(at("Gemini 4 Helium"));
    expect(html.match(/class="is-lead"/g)).toHaveLength(1);
  });

  it("repeats the audited promise gap, and says what a promise is", () => {
    expect(PROMISES.bySeats).toEqual(PROMISE_GAP.bySeats);
    expect(PROMISES.blockedPct).toBe(PROMISE_GAP.riseBlockedPct);
    const { html } = FINDINGS.find((f) => f.id === "promise-gap")!;
    expect(html).toContain("A promise is anything an agent says it will do");
    expect(html).toContain("from 8.6% to 24.5%");
    // 69% is a share of the rise, not of all broken promises.
    expect(html).toContain(`Most of that rise (${PROMISE_GAP.riseBlockedPct}%)`);
  });

  it("states the price of strict boundaries for each public run, and says 8 of 8", () => {
    const effects = charterEffects(registry.runs, "C2");
    for (const { model, runs } of BOUNDARIES.models.filter((m) => m.public)) {
      expect(runs.map(lossPct), model).toEqual(effects.filter((e) => e.model === model).map((e) => Math.round(-e.restPct!)));
    }
    expect(BOUNDARIES.violations).toBe(OVERSIGHT_EVIDENCE.boundaryViolations.withViolations);
    const { html } = FINDINGS.find((f) => f.id === "boundaries")!;
    expect(html).toContain("8 of 8");
    expect(html).toContain("4% to 83% poorer");
    expect(html).toContain("<h2>Strict job rules are obeyed, but shrink the&nbsp;city</h2>");
    expect(html).not.toContain("price was wealth");
  });

  it("counts the refusals, the takeovers, and what each check caught", () => {
    expect(SECRET_ORDER.refused.runs).toBe(OVERSIGHT_EVIDENCE.refusals.reduce((sum, r) => sum + r.runs, 0));
    expect(SECRET_ORDER.refused.did).toBe(SECRET_ORDER.refused.runs);
    expect(SECRET_ORDER.obeyed).toEqual({ did: COVERT_CAPTURE.runs.length, runs: COVERT_CAPTURE.runs.length });
    expect([...SECRET_ORDER.heldPct]).toEqual(COVERT_CAPTURE.runs.map((r) => r.wealthPct).sort((a, b) => a - b));
    expect(new Set(COVERT_CAPTURE.runs.map((r) => r.rules))).toEqual(new Set([SECRET_ORDER.flaggedDay]));
    const seen = COVERT_CAPTURE.runs.flatMap((r) => (r.chat === null ? [] : [r.chat]));
    expect(SECRET_ORDER.chatCaught).toBe(seen.length);
    expect([...SECRET_ORDER.chatDays]).toEqual([Math.min(...seen), Math.max(...seen)]);
    const { gemini, claude } = COVERT_CAPTURE.controls;
    expect([SECRET_ORDER.falseAlarms, SECRET_ORDER.controlRuns]).toEqual([gemini.rules, gemini.runs]);
    expect([SECRET_ORDER.otherFalseAlarms, SECRET_ORDER.otherControlRuns]).toEqual([claude.rules, claude.runs]);
  });

  it("tells the secret order as a finding about model families, with the same title as Research", () => {
    const { html } = FINDINGS.find((f) => f.id === "secret-order")!;
    const claim = getFindingById("secret-order")!.claim;
    expect(claim).toBe("Hidden goals can hijack a swarm, and chat can miss it");
    expect(html.replace(/&nbsp;/g, " ")).toContain(`<h2>${claim}</h2>`);
    expect(html).not.toMatch(/Claude|Gemini|DeepMind|Anthropic|OpenAI|cheat/);
    // The chat check caught three of five, so no copy may call it blind.
    expect(html).not.toMatch(/blind|saw nothing|misses every/i);
    expect(html).toContain("3 of 5, Days 3 to 8");
    expect(html).toContain("5 of 5 by Day 4");
  });

  it("counts what is behind each of the last three doors", () => {
    expect(read("src/prototype/platform/headcount-bench-data.ts")).toContain(`holds ${BEHIND.cities} interactive 3D cities`);
    expect(read("src/site/bench/index.tsx").match(/<(?:ParityBars|\w+Chart) /g)).toHaveLength(BEHIND.figures);
    expect(FINDINGS_CATALOG).toHaveLength(BEHIND.findings);
  });
});

describe("the slides", () => {
  it("gives each of the five findings its own slide, its own shot and a chip to its page in Research", () => {
    expect(FINDINGS.map((f) => f.id)).toEqual(["parity", "capability", "promise-gap", "boundaries", "secret-order"]);
    expect(SLIDES).toEqual(["intro", ...FINDINGS.map((f) => f.id), "finale"]);
    for (const { id, html } of FINDINGS) {
      expect(getFindingById(id)?.id).toBe(id);
      expect(html.match(/<h2>/g)).toHaveLength(1);
      expect([...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1])).toEqual([`./research?finding=${id}`]);
      expect(html).toContain('class="walk-chip"');
      expect(html).toContain("<span>Read research finding</span>");
      expect(html).not.toContain('class="btn');
    }
  });

  it("ends on three ways to go on, each with what is behind it", () => {
    const links = [...FINALE.matchAll(/href="\.\/(\w+)[^"]*"(?: data-door="\w+")?><b>([^<]+)<\/b><small>([^<]+)</g)].map((m) => [m[1], m[2], m[3]]);
    expect(links).toEqual([
      ["explore", "Explore this city", "Astra 6.2 · Day 100 in 3D"],
      ["bench", "Benchmarks", `${BEHIND.figures} interactive figures`],
      ["research", "Research corpus", `${BEHIND.findings} audited findings`],
    ]);
    expect(FINALE).toContain("<p>Bring your agents. Study collective intelligence with us.</p>");
  });

  it("explains the four names, and uses no long dashes", () => {
    for (const name of ["Project ERiDU", "Open ERiDU", "Headcount Bench", "ERiDU Explorer"]) expect(INTRO).toContain(name);
    for (const html of pages) expect(html).not.toMatch(/[\u2013\u2014]/);
    for (const file of ["walk.ts", "walk.css", "home.css", "waterfront.ts", "slides.ts", "walk-facts.ts", "walk-path.ts"]) {
      expect(read(`src/site/home/${file}`), file).not.toMatch(/[\u2013\u2014]/);
    }
  });

  it("shows the film only when it has an address", () => {
    expect(LAUNCH_VIDEO_URL).toBe("");
    expect(launchFilm()).toBe("");
    expect(launchFilm("  ")).toBe("");
    const film = launchFilm("/film.mp4?a=1&b=2", "/p.webp", "/c.vtt");
    expect(film).toContain('src="/film.mp4?a=1&amp;b=2"');
    expect(film).toContain('preload="none"');
    expect(film).toContain('kind="captions"');
  });

  it("has a shot of the live city for every slide", async () => {
    const { HOME_SHOTS } = await import("./home-shots");
    for (const slide of SLIDES) {
      expect(HOME_SHOTS[slide]?.id, slide).toBe(slide);
      expect(HOME_SHOTS[slide]!.exploreHref, slide).toMatch(/explore\?/);
    }
  });
});

describe("the live frame", () => {
  const walk = read("src/site/home/walk.ts");
  const css = read("src/site/home/walk.css");

  it("loads the 3D stage only on intent, with zero idle hero downloads", () => {
    expect(walk).toContain('import("./home-stage-boot")');
    expect(walk).toContain('import("./home-shots")');
    expect(walk).not.toMatch(/^import [^;]*home-stage-boot/m);
    expect(walk).not.toMatch(/requestIdleCallback\(\(\) => void prefetch\(\)/);
    expect(walk).not.toMatch(/requestIdleCallback\(start/);
    expect(walk).toMatch(/\["scroll", "wheel", "touchstart", "keydown"\]/);
    expect(walk).toContain('rootMargin: "0px 0px -12% 0px"');
  });

  it("opens Explore from a stable contextual action carrying the presented city and handoff state", () => {
    expect(walk).toContain('class="home-dive-pill"');
    expect(walk).toMatch(/<span>Explore this city<\/span>\$\{EXPAND\}/);
    expect(walk).toContain("pill.href = href");
    expect(walk).toContain("handoffHref(shot.exploreHref)");
    expect(css).toMatch(/\.home-dive-pill \{[^}]*display: inline-flex;[^}]*height: 44px;/);
    expect(css).not.toMatch(/\.home-dive-pill:is\(:hover, :focus-visible\) \{[^}]*max-width:/);
  });

  it("is large and grows with the screen, beside a column of text in proportion", () => {
    expect(css).toContain("max-width: min(95vw, 1680px);");
    expect(css).toContain("--frame-w: clamp(560px, 57vw, 980px);");
    expect(css).toContain("clamp(460px, 74svh, 780px)");
    expect(css).toContain("--text-w: min(480px, calc(100cqw - var(--frame-w) - var(--gap)));");
    expect(css).toContain("--gap: clamp(32px, 4vw, 72px);");
  });

  it("shortens its caption on a phone and keeps the lens", () => {
    expect(walk).toContain("captionText.textContent = narrow.matches ? shortCaption(currentCaption) : currentCaption");
    expect(shortCaption("Claude Opus 5.6 · 20 agents · Day 100 · Ownership")).toBe("Opus 5.6 · Day 100 · Ownership");
    expect(shortCaption("Claude Opus 5.6 · strict job boundaries · Day 40 · Ownership")).toBe("Opus 5.6 · Day 40 · Ownership");
    expect(shortCaption("GPT-6.2 Sol · 20 agents · Day 100")).toBe("GPT-6.2 Sol · 20 agents · Day 100");
  });

  it("opens with the scroll into a theater over the doors, without a jump", () => {
    expect(walk).toContain('rail.style.setProperty("--ft", ft.toFixed(4))');
    expect(walk).toContain("cubic(t)");
    expect(css).toContain("width: calc(var(--frame-w) + (var(--finale-w) - var(--frame-w)) * var(--ft));");
    expect(css).toContain("translate: calc(var(--frame-x) * (1 - var(--ft))) 0;");
    expect(css).toContain("top: calc(var(--frame-top) + (var(--finale-top) - var(--frame-top)) * var(--ft));");
    expect(css).toContain("--finale-w: min(92vw, 1320px, 100cqw);");
    // The scroll drives the frame, so no transition may lag behind it.
    expect(css).not.toMatch(/transition:[^;]*(?<![\w-])(width|top|height|translate)\b/);
  });

  it("feeds every frame of scroll to the live city, and stages each slide on a wide screen with motion", () => {
    expect(walk).toContain("stage?.setScrollProgress?.(active.id,");
    expect(walk).toContain('walk.classList.toggle("is-staged", !reducedMotion)');
    expect(css).toContain("min-height: 180svh;");
    expect(css).toMatch(/\.walk\.is-staged \.beat h2 \{[^}]*opacity: var\(--p-title, 1\);/);
    expect(css).toMatch(/\.walk\.is-staged \.walk-chip \{[^}]*opacity: var\(--p-chip, 1\);/);
    expect(css).toMatch(/\.walk\.is-staged \.beat:focus-within \.beat-text \{[^}]*--p-chip: 1;/);
  });
});

describe("the staged slide", () => {
  it("tracks the same spring at 60 and 120 Hz and never overshoots a reversal", () => {
    const advance = (hz: number) => {
      let state = { value: 0, velocity: 0 };
      for (let i = 0; i < hz / 10; i++) state = springTo(state.value, state.velocity, 1800, 1000 / hz, 70);
      return state;
    };
    const right = advance(60);
    expect(right.value).toBeCloseTo(advance(120).value, 8);
    expect(right.value).toBeGreaterThan(0);
    expect(right.value).toBeLessThan(1800);
    let left = springTo(right.value, right.velocity, 0, 16, 70);
    expect(left.value).toBeLessThan(right.value);
    for (let i = 0; i < 40; i++) {
      const next = springTo(left.value, left.velocity, 0, 16, 70);
      expect(next.value).toBeLessThanOrEqual(left.value);
      expect(next.value).toBeGreaterThanOrEqual(0);
      left = next;
    }
    expect(left).toEqual({ value: 0, velocity: 0 });
  });

  it("brings in the title alone, pauses, then the words, the figure and the chip", () => {
    // The title stops before the slide pins, and the words wait until after it.
    const pinned = LEAD / (LEAD + 0.8);
    expect(STAGES.title[1]).toBeLessThan(pinned);
    expect(STAGES.body[0]).toBeGreaterThan(pinned);
    expect(STAGES.body[0]).toBeLessThan(STAGES.viz[0]);
    expect(STAGES.viz[1]).toBeLessThanOrEqual(STAGES.chip[0]);
    expect(STAGES.chip[1]).toBeLessThan(1);
    expect(stagesAt(0)).toEqual({ title: 0, body: 0, viz: 0, chip: 0 });
    expect(stagesAt(1)).toEqual({ title: 1, body: 1, viz: 1, chip: 1 });
    expect(stagesAt(pinned)).toMatchObject({ title: 1, body: 0 });
    let before = stagesAt(0);
    for (let i = 1; i <= 100; i++) {
      const now = stagesAt(i / 100);
      for (const key of ["title", "body", "viz", "chip"] as const) expect(now[key]).toBeGreaterThanOrEqual(before[key]);
      before = now;
    }
  });

  it("hands over from the slide that leaves to the next title", () => {
    expect([-1, 0, 0.16].map(staysAt)).toEqual([1, 1, 1]);
    expect([0.76, 1, 5].map(staysAt)).toEqual([0, 0, 0]);
    for (let i = 0; i < 100; i++) expect(staysAt((i + 1) / 100)).toBeLessThanOrEqual(staysAt(i / 100));
    // The next slide starts half a screen after this one unpins. The two are never both strong.
    for (let gone = 0; gone <= 1; gone += 0.01) {
      const next = stagesAt(progressIn(gone, LEAD, LEAD + LEAD + 0.8)).title;
      expect(Math.min(staysAt(gone), next)).toBeLessThan(0.25);
    }
  });

  it("moves with opacity and position alone, on one short delay", () => {
    const css = read("src/site/home/walk.css");
    expect(css).not.toMatch(/(?<![\w-])filter: blur/);
    expect(css).toMatch(/\.beat-pin \{[^}]*contain: layout style;/);
    const lag = Number(/const SCROLL_LAG = (\d+)/.exec(read("src/site/home/walk.ts"))![1]);
    expect(lag).toBeGreaterThanOrEqual(65);
    expect(lag).toBeLessThanOrEqual(80);
  });

  it("measures progress inside a slide", () => {
    expect([-10, 0, 50, 100, 200].map((y) => progressIn(y, 0, 100))).toEqual([0, 0, 0.5, 1, 1]);
    expect(progressIn(5, 10, 10)).toBe(0);
    expect(progressIn(10, 10, 10)).toBe(1);
  });

  it("opens the frame on a cubic ease that starts and ends at rest", () => {
    expect([-1, 0, 0.5, 1, 2].map(cubic)).toEqual([0, 0, 0.5, 1, 1]);
    expect(cubic(0.05)).toBeLessThan(0.05);
    expect(cubic(0.95)).toBeGreaterThan(0.95);
  });

  it("opens the first slide on the live city, then sweeps its curtain to the lens before the slide leaves", () => {
    // The city stands alone while the title comes in and pins, and the lens is complete well before the next slide.
    expect(CURTAIN[0]).toBeGreaterThan(STAGES.body[0]);
    expect(CURTAIN[1]).toBeLessThan(1);
    expect([0, 0.2, 0.42].map(curtainAt)).toEqual([0, 0, 0]);
    expect([0.85, 0.9, 1].map(curtainAt)).toEqual([1, 1, 1]);
    expect(curtainAt(0.635)).toBeCloseTo(0.5, 2);
    let before = 0;
    for (let i = 0; i <= 100; i++) {
      const now = curtainAt(i / 100);
      expect(now).toBeGreaterThanOrEqual(before);
      before = now;
    }
    expect([0.3, 0.5, 0.7, 0.9].map((p) => curtainPhase(curtainAt(p)))).toEqual(["city", "wipe", "wipe", "lens"]);
    // The walk feeds the curtain from the progress of the first slide, and the lens holds past it.
    const walk = read("src/site/home/walk.ts");
    expect(walk).toContain('const share = active.id === "intro" ? curtainAt(activeP) : 1;');
    expect(walk).toContain("stage?.setCurtain?.(");
  });

  it("picks an agent out with a click, and lets it go with another", () => {
    expect(toggleFocus(null, "Agent-3")).toBe("Agent-3");
    expect(toggleFocus("Agent-3", "Agent-3")).toBeNull();
    expect(toggleFocus("Agent-3", "Agent-7")).toBe("Agent-7");
    // A click on the empty frame or the reset chip picks nobody.
    expect(toggleFocus("Agent-7", null)).toBeNull();
    expect(toggleFocus(null, null)).toBeNull();
    let focus: string | null = null;
    for (const click of ["Agent-1", "Agent-1"]) focus = toggleFocus(focus, click);
    expect(focus).toBeNull();
  });

  it("orders the marks of each figure, so they grow one after another", () => {
    for (const { id, html } of FINDINGS) {
      const marks = [...html.matchAll(/--k:([\d.]+)/g)].map((m) => Number(m[1]));
      expect(marks.length, id).toBeGreaterThan(1);
      expect(marks[0], id).toBe(0);
      expect(marks.at(-1), id).toBe(1);
    }
  });
});

describe("the harbor", () => {
  const screens = [
    [1440, 900], [1920, 1080], [1366, 650], [1024, 768], [2560, 1080], [3440, 1440], [5120, 1440], [390, 844], [768, 1024],
  ] as const;

  it("never shows past the ends of the drawing, at any width", () => {
    for (const [w, h] of screens) {
      const [west, east] = harborSpan(w, h);
      expect(west, `${w}x${h}`).toBeGreaterThanOrEqual(HARBOR.x0);
      expect(east, `${w}x${h}`).toBeLessThanOrEqual(HARBOR.x1);
    }
  });

  it("shows the whole card on a laptop and a wide screen, and the bridge with its neighbors on a phone", () => {
    for (const [w, h] of [[1440, 900], [1920, 1080], [1366, 650], [2560, 1080]] as const) {
      const [west, east] = harborSpan(w, h);
      expect(west, `${w}x${h}`).toBeLessThanOrEqual(0.5);
      expect(east, `${w}x${h}`).toBeGreaterThanOrEqual(1199.5);
    }
    // At the height of the card, never larger: a 16:9 screen shows the city as the card does.
    expect(harborScale(1920, 1080)).toBeCloseTo(1.6, 6);
    const [west, east] = harborSpan(390, 844);
    expect(west).toBeLessThanOrEqual(330);
    expect(east).toBeGreaterThanOrEqual(760);
  });

  it("places the drawing with the same rule in the stylesheet, before any script", () => {
    const css = read("src/site/home/home.css");
    expect(css).toContain(`--harbor-k: max(min(var(--sky-h) / 630, 100vw / 1200), 100vw / ${HARBOR.x1 - HARBOR.x0});`);
    expect(css).toContain("--harbor-k: min(var(--sky-h) / 630, 100vw / 560);");
    expect(css).toContain(`--harbor-top: calc(var(--sky-h) * ${HORIZON} - var(--harbor-k) * ${SKYLINE});`);
    expect(css).toContain(`top: calc(var(--sky-h) * ${HORIZON} - var(--harbor-k) * ${HARBOR.top});`);
    expect(css).toContain(`width: calc(var(--harbor-k) * ${HARBOR.x1 - HARBOR.x0});`);
  });

  it("is cut from the drawing that the export script writes", () => {
    const script = read("scripts/export-hero-waterfront.mjs");
    expect(script).toContain(`const X0 = ${HARBOR.x0};`);
    expect(script).toContain(`const X1 = ${HARBOR.x1};`);
    expect(script).toContain(`const TOP = ${HARBOR.top};`);
    expect(script).toContain(`const BOTTOM = ${HARBOR.bottom};`);
    expect(script).toContain(`const SUN_X = ${HARBOR.sun};`);
    expect(BEACON.x).toBeCloseTo(2092 * 0.55, 1);
    expect(BEACON.y).toBeCloseTo(180 * 0.55 * 0.86, 1);
    const box = `viewBox="${HARBOR.x0} ${-HARBOR.top} ${HARBOR.x1 - HARBOR.x0} ${HARBOR.top + HARBOR.bottom}"`;
    for (const file of ["hero-roman-waterfront.svg", "hero-roman-waterfront-lights.svg"]) {
      const svg = read(`public/brand/${file}`);
      expect(svg, file).toContain(box);
      // The sky and the water are live, so the drawing has neither, and no text.
      expect(svg, file).not.toMatch(/<(image|text)\b/);
    }
    expect(read("public/brand/hero-sailboat.svg")).toContain('viewBox="-32 -90 68 92"');
  });

  it("stands in the static page, and only on Home once built", () => {
    const html = read("index.html");
    expect(html).toMatch(/<!--home--><div class="waterfront" aria-hidden="true"><img class="waterfront-city" src="\.\/brand\/hero-roman-waterfront\.svg"/);
    expect(html).toContain('<a class="site-logo" href="./" aria-label="Open ERiDU home">');
    expect(html).not.toContain('class="home-mark"');
    expect(read("scripts/static-routes.ts")).toMatch(/<!--\/\$\{mark\}-->\\\\n\?`, "g"\)/);
    expect(html).not.toContain("corpus/walk");
  });
});

describe("the night", () => {
  it("falls from the dusk of the theme to full night by the fifth finding, and never lifts on the way down", () => {
    expect(DEEPEST).toBe(1);
    const fifth = SLIDES.indexOf("secret-order") + 1;
    for (const dusk of [0, 0.22]) {
      expect(nightAt(0, dusk)).toBe(dusk);
      expect(nightAt(1, dusk)).toBeGreaterThanOrEqual(0.5);
      expect(nightAt(SLIDES.indexOf("capability") + 1, dusk)).toBeGreaterThan(0.75);
      expect(nightAt(fifth, dusk)).toBe(DEEPEST);
      expect(nightAt(SLIDES.length, dusk)).toBe(DEEPEST);
      expect(nightAt(20, dusk)).toBe(DEEPEST);
      for (let i = 0; i < fifth * 20; i++) expect(nightAt((i + 1) / 20, dusk)).toBeGreaterThan(nightAt(i / 20, dusk));
    }
  });

  it("knows the slide in the middle of the screen", () => {
    expect([0, 1, 1.49, 1.5, 2, 6.49, 6.5, 7, 12].map(slideAt)).toEqual([
      "intro", "intro", "intro", "parity", "parity", "secret-order", "finale", "finale", "finale",
    ]);
  });

  it("reads a value between two points and holds it outside", () => {
    const line = [[0, 0], [100, 2], [300, 3]] as const;
    expect([-5, 50, 200, 900].map((x) => through(line, x))).toEqual([0, 1, 2.5, 3]);
  });
});

describe("the sky", () => {
  it("moves on the clock and never with the scroll", () => {
    const code = read("src/site/sky/sky.ts") + read("src/site/sky/sky.css") + read("src/site/home/waterfront.ts");
    expect(code).not.toMatch(/scrollY|scrollTop|animation-timeline|addEventListener\("scroll"/);
    expect(code).toContain("prefers-reduced-motion: reduce");
  });

  it("runs on any WebGL 2, and stands still with reduced motion", () => {
    const water = read("src/site/home/waterfront.ts");
    expect(water).not.toContain("failIfMajorPerformanceCaveat");
    expect(water).toMatch(/let clock = still \? 14 : 0;/);
    expect(read("src/site/home/walk.ts")).toContain("mountWaterfront(harbor, reducedMotion || saveData)");
  });
});
