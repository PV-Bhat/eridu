import { afterEach, describe, expect, it, vi } from "vitest";
import indexHtml from "../../../index.html?raw";
import arrivalSrc from "../../arrival.ts?raw";

const getBuiltin = (
  globalThis as unknown as { process: { getBuiltinModule: (id: string) => unknown } }
).process.getBuiltinModule;
const nodeFs = getBuiltin("node:fs") as { readFileSync(p: string, enc: "utf8"): string };
const nodePath = getBuiltin("node:path") as { resolve(...parts: string[]): string; dirname(p: string): string };
const nodeUrl = getBuiltin("node:url") as { fileURLToPath(u: string): string };
const arrivalCss = nodeFs.readFileSync(
  nodePath.resolve(nodePath.dirname(nodeUrl.fileURLToPath(import.meta.url)), "../../arrival.css"),
  "utf8",
);
import {
  _resetArrivalForTests,
  beginGameArrival, finishArrival, arrivalTrack, getArrivalEvents,
} from "../../arrival";

const ALLOWED_WAAPI_PROPS = new Set(["offset", "transform", "opacity", "easing", "composite"]);

const ALL_LOADING_TARGETS = [
  ".arrival-sun-svg",
  ".arrival-sun-corona",
  ".arrival-dawn-band",
  ".arrival-parchment-sky",
  ".arrival-horizon-line--l",
  ".arrival-horizon-line--r",
  ".sun-ray-1",
  ".sun-ray-2",
  ".sun-ray-3",
  ".sun-ray-4",
  ".sun-ray-5",
  "#skyline-lit-1",
  "#skyline-lit-2",
  "#skyline-lit-3",
  "#skyline-lit-4",
  "#skyline-lantern",
  ".arrival-water-glint",
  ".arrival-living-layer",
] as const;

const HTML_ROOT_TARGETS = [
  ".arrival-sun-svg",
  ".arrival-sun-corona",
  ".arrival-dawn-band",
  ".arrival-parchment-sky",
  ".arrival-horizon-line--l",
  ".arrival-horizon-line--r",
  ".arrival-water-glint",
  ".arrival-living-layer",
] as const;

const HOIST_CANDIDATE_TARGETS = [
  ".sun-ray-1",
  ".sun-ray-2",
  ".sun-ray-3",
  ".sun-ray-4",
  ".sun-ray-5",
  "#skyline-lit-1",
  "#skyline-lit-2",
  "#skyline-lit-3",
  "#skyline-lit-4",
  "#skyline-lantern",
] as const;

const BEAT2_DISSOLVE_TARGETS = [
  ".arrival-sky-night",
  ".arrival-parchment-wrap",
  ".arrival-dawn-band",
  ".arrival-skyline-wrap",
  ".arrival-living-layer",
  ".arrival-water",
  ".arrival-sun-clip",
  ".arrival-horizon-wrap",
  ".arrival-stage",
  ".reading",
] as const;

interface AuditedArrivalLayer {
  selector: string;
  tag: string;
  svgNestingDepth: number;
  isHtmlCompositingRoot: boolean;
  requiresHoistForEdgeCompositor: boolean;
}

/**
 * Deterministic static HTML/SVG nesting audit for `#arrival`:
 * Blink/Edge promotes HTML-level elements (`<div>`, top-level `<svg>`) to dedicated GPU
 * compositor layers (`cc::Layer`), whereas interior `<g>` / `<path>` children inside an `<svg>`
 * (`svgNestingDepth > 0`) paint into their parent `<svg>` backing store on the main thread.
 */
function auditArrivalMarkupLayers(html: string): Map<string, AuditedArrivalLayer> {
  const start = html.indexOf('<div id="arrival"');
  const end = html.indexOf('<script type="module"', Math.max(0, start));
  const slice = start >= 0 ? html.slice(start, end > start ? end : undefined) : html;

  const found = new Map<string, AuditedArrivalLayer>();
  const tagRe = /<\/?([a-zA-Z][\w:-]*)([^>]*?)(\/?)>/g;
  let svgDepth = 0;

  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(slice)) !== null) {
    const raw = m[0];
    const tag = m[1]!.toLowerCase();
    const attrs = m[2] ?? "";
    const isClosing = raw.startsWith("</");
    const isSelfClosing = m[3] === "/";

    if (isClosing) {
      if (tag === "svg") svgDepth = Math.max(0, svgDepth - 1);
      continue;
    }

    const idMatch = attrs.match(/\bid="([^"]+)"/);
    const classMatch = attrs.match(/\bclass="([^"]+)"/);
    const idVal = idMatch ? idMatch[1]! : "";
    const classes = classMatch ? classMatch[1]!.split(/\s+/).filter(Boolean) : [];

    // Record selector match BEFORE incrementing svgDepth so a top-level `<svg>` has depth 0
    // (promoted HTML-level root) while its child `<g>` / `<path>` nodes have depth >= 1.
    for (const sel of ALL_LOADING_TARGETS) {
      const matches =
        (sel.startsWith("#") && idVal === sel.slice(1)) ||
        (sel.startsWith(".") && classes.includes(sel.slice(1)));
      if (matches && !found.has(sel)) {
        const isHtmlCompositingRoot = svgDepth === 0 && (tag === "div" || tag === "svg" || tag === "span");
        found.set(sel, {
          selector: sel,
          tag,
          svgNestingDepth: svgDepth,
          isHtmlCompositingRoot,
          requiresHoistForEdgeCompositor: !isHtmlCompositingRoot,
        });
      }
    }

    if (tag === "svg" && !isSelfClosing) {
      svgDepth++;
    }
  }

  return found;
}

interface MockAnimationRecord {
  target: string;
  tag: string;
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
  currentTime: number;
  playbackRate: number;
  playState: "running" | "paused" | "idle";
  cancelled: boolean;
  onfinish: (() => void) | null;
  play: () => void;
  pause: () => void;
  cancel: () => void;
  updatePlaybackRate: (rate: number) => void;
}

function createMockArrivalDom(mode: "current-inline-svg" | "hoisted-html-svg") {
  const animations: MockAnimationRecord[] = [];
  const rootStyleWrites: Array<[string, string]> = [];
  const bodyAppended: Array<Record<string, unknown>> = [];

  const makeEl = (tag: string, name: string) => {
    const attrs = new Map<string, string>();
    return {
      tagName: tag.toUpperCase(),
      name,
      hidden: false,
      textContent: "",
      dataset: {} as Record<string, string>,
      style: {
        width: "",
        pointerEvents: "",
        setProperty(k: string, v: string) {
          if (name === "#arrival") rootStyleWrites.push([k, v]);
        },
      },
      classList: {
        add: vi.fn(),
        remove: vi.fn(),
      },
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      getAttribute: (k: string) => attrs.get(k) ?? null,
      removeAttribute: (k: string) => attrs.delete(k),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      animate(keyframes: Keyframe[], options: KeyframeAnimationOptions): Animation {
        const rec: MockAnimationRecord = {
          target: name,
          tag: tag.toLowerCase(),
          keyframes,
          options,
          currentTime: 0,
          playbackRate: 1,
          playState: "running",
          cancelled: false,
          onfinish: null,
          play() {
            this.playState = "running";
          },
          pause() {
            this.playState = "paused";
          },
          cancel() {
            this.cancelled = true;
            this.playState = "idle";
          },
          updatePlaybackRate(rate: number) {
            this.playbackRate = rate;
          },
        };
        animations.push(rec);
        return rec as unknown as Animation;
      },
    };
  };

  const rayTag = mode === "hoisted-html-svg" ? "svg" : "g";
  const litTag = mode === "hoisted-html-svg" ? "svg" : "path";

  const bySel: Record<string, ReturnType<typeof makeEl>> = {
    ".arrival-sky-night": makeEl("div", ".arrival-sky-night"),
    ".arrival-parchment-wrap": makeEl("div", ".arrival-parchment-wrap"),
    ".arrival-parchment-sky": makeEl("div", ".arrival-parchment-sky"),
    ".arrival-dawn-band": makeEl("div", ".arrival-dawn-band"),
    ".arrival-sun-clip": makeEl("div", ".arrival-sun-clip"),
    ".arrival-sun-corona": makeEl("div", ".arrival-sun-corona"),
    ".arrival-sun-svg": makeEl("div", ".arrival-sun-svg"),
    ".arrival-skyline-wrap": makeEl("div", ".arrival-skyline-wrap"),
    ".arrival-living-layer": makeEl("div", ".arrival-living-layer"),
    ".arrival-water": makeEl("div", ".arrival-water"),
    ".arrival-water-glint": makeEl("div", ".arrival-water-glint"),
    ".arrival-horizon-wrap": makeEl("div", ".arrival-horizon-wrap"),
    ".arrival-horizon-line--l": makeEl("div", ".arrival-horizon-line--l"),
    ".arrival-horizon-line--r": makeEl("div", ".arrival-horizon-line--r"),
    ".arrival-stage": makeEl("div", ".arrival-stage"),
    ".reading": makeEl("div", ".reading"),
    ".arrival-status": makeEl("span", ".arrival-status"),
    ".sun-ray-1": makeEl(rayTag, ".sun-ray-1"),
    ".sun-ray-2": makeEl(rayTag, ".sun-ray-2"),
    ".sun-ray-3": makeEl(rayTag, ".sun-ray-3"),
    ".sun-ray-4": makeEl(rayTag, ".sun-ray-4"),
    ".sun-ray-5": makeEl(rayTag, ".sun-ray-5"),
    "#skyline-lit-1": makeEl(litTag, "#skyline-lit-1"),
    "#skyline-lit-2": makeEl(litTag, "#skyline-lit-2"),
    "#skyline-lit-3": makeEl(litTag, "#skyline-lit-3"),
    "#skyline-lit-4": makeEl(litTag, "#skyline-lit-4"),
    "#skyline-lantern": makeEl(rayTag, "#skyline-lantern"),
  };
  const pctLeft = makeEl("span", ".arrival-horizon-pct--left");
  const pctRight = makeEl("span", ".arrival-horizon-pct--right");

  const panel = {
    ...makeEl("div", "#arrival"),
    querySelector(sel: string) {
      return bySel[sel] ?? null;
    },
    querySelectorAll(sel: string) {
      return sel === ".arrival-horizon-pct" ? [pctLeft, pctRight] : [];
    },
  };

  return { panel, bySel, animations, rootStyleWrites, bodyAppended };
}

function assertTransformOpacityOnly(anims: readonly MockAnimationRecord[]) {
  for (const anim of anims) {
    expect(anim.keyframes.length, `${anim.target}: expected >=2 keyframes`).toBeGreaterThanOrEqual(2);
    for (const kf of anim.keyframes) {
      for (const prop of Object.keys(kf)) {
        expect(
          ALLOWED_WAAPI_PROPS.has(prop),
          `${anim.target} animates non-compositor property "${prop}"`,
        ).toBe(true);
      }
      if ("transform" in kf && kf.transform !== undefined) {
        const tf = String(kf.transform);
        expect(
          /^(?:translate3d|scale|scaleX|scaleY)\(/.test(tf),
          `${anim.target} transform "${tf}" must use GPU-friendly translate3d/scale`,
        ).toBe(true);
      }
      if ("opacity" in kf && kf.opacity !== undefined) {
        const op = Number(kf.opacity);
        expect(Number.isFinite(op) && op >= 0 && op <= 1).toBe(true);
      }
    }
  }
}

describe("Game arrival compositor",()=>{
  afterEach(()=>{_resetArrivalForTests();vi.useRealTimers();vi.unstubAllGlobals();});
  function setup(reduced=false,linear=true){
    vi.useFakeTimers();
    const dom=createMockArrivalDom("hoisted-html-svg");
    let ms=0, step:FrameRequestCallback=()=>{};
    vi.stubGlobal("document",{timeline:{get currentTime(){return ms;}},getElementById:(id:string)=>id==="arrival"?dom.panel:null});
    vi.stubGlobal("window",{setTimeout,clearTimeout,addEventListener:vi.fn(),removeEventListener:vi.fn(),matchMedia:()=>({matches:reduced})});
    vi.stubGlobal("CSS",{supports:()=>linear});
    vi.stubGlobal("requestAnimationFrame",(fn:FrameRequestCallback)=>{step=fn;return 1;});
    vi.stubGlobal("cancelAnimationFrame",vi.fn());
    const advance=(end:number)=>{while(ms<end){const delta=Math.min(16,end-ms);ms+=delta;vi.advanceTimersByTime(delta);step(ms);}};
    return {dom,advance};
  }
  it("uses sampled easing, reveals immediately on readiness, and never locks #app",()=>{
    const {dom,advance}=setup();
    beginGameArrival();
    expect(dom.animations.length).toBe(ALL_LOADING_TARGETS.length);
    for(const a of dom.animations){
      expect(a.options.duration).toBe(12000);
      expect(a.options.easing?.split(",")).toHaveLength(120);
      expect(a.playbackRate).toBe(1);
    }
    advance(500);const p=window.__ERIDU_ARRIVAL__!.getProgress();
    arrivalTrack("data",1);arrivalTrack("data",0);
    expect(window.__ERIDU_ARRIVAL__!.getProgress()).toBe(p);
    finishArrival();
    expect(getArrivalEvents().map(e=>e.kind)).toEqual(["begin","reveal"]);
    expect(dom.panel.dataset.leaving).toBe("1");
    expect(window.__ERIDU_ARRIVAL__!.getProgress()).toBe(1);
    assertTransformOpacityOnly(dom.animations);
    expect(dom.rootStyleWrites).toEqual([]);
    advance(680);
    expect(dom.panel.hidden).toBe(true);
    expect(getArrivalEvents().map(e=>e.kind)).toEqual(["begin","reveal","finish"]);
    // Re-entering with Hub/Research bypasses the sunrise completely
    beginGameArrival(true);
    finishArrival();
    advance(900);
    expect(dom.panel.hidden).toBe(true);
    expect(getArrivalEvents().map(e=>e.kind)).toEqual(["begin","reveal","finish","begin","reveal","finish"]);
  });
  it.each([true,false])("reveals immediately without mandatory wait and allows dismissal, reduced=%s",reduced=>{
    const {dom,advance}=setup(reduced,false);
    beginGameArrival();
    window.__ERIDU_ARRIVAL__!.dismiss();
    expect(getArrivalEvents().map(e=>e.kind)).toContain("reveal");
    if (reduced) {
      expect(dom.panel.hidden).toBe(true);
      expect(getArrivalEvents().map(e=>e.kind)).toEqual(["begin","reveal","finish"]);
    } else {
      expect(dom.panel.dataset.leaving).toBe("1");
      advance(165);
      expect(dom.panel.hidden).toBe(true);
    }
  });
  it("bypasses arrival completely on hub and research data-entry routes",()=>{
    vi.useFakeTimers();
    const dom=createMockArrivalDom("hoisted-html-svg");
    const appEl={inert:true};
    vi.stubGlobal("document",{documentElement:{dataset:{entry:"hub"}},timeline:{get currentTime(){return 0;}},getElementById:(id:string)=>id==="arrival"?dom.panel:id==="app"?appEl:null});
    vi.stubGlobal("window",{setTimeout,clearTimeout,addEventListener:vi.fn(),removeEventListener:vi.fn(),matchMedia:()=>({matches:false})});
    beginGameArrival();
    expect(dom.panel.hidden).toBe(true);
    expect(appEl.inert).toBe(false);
    expect(dom.animations).toHaveLength(0);
    expect(getArrivalEvents()).toHaveLength(0);
  });
});

describe("Sprint 7 Arrival SVG Hoist Contract & Zero-Paint-Stall Hygiene", () => {
  afterEach(() => {
    _resetArrivalForTests();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("audits live index.html layer promotion and verifies exact SVG hoist contract parity", () => {
    const liveAudit = auditArrivalMarkupLayers(indexHtml);

    // Every single one of the 15 animated WAAPI targets must exist in index.html
    for (const sel of ALL_LOADING_TARGETS) {
      expect(liveAudit.has(sel), `Missing animated target ${sel} in viewer/index.html`).toBe(true);
    }

    // All 5 HTML-level targets must ALREADY be top-level HTML compositing roots (svgNestingDepth === 0)
    for (const sel of HTML_ROOT_TARGETS) {
      const rec = liveAudit.get(sel)!;
      expect(rec.svgNestingDepth, `${sel} must not sit inside another <svg>`).toBe(0);
      expect(rec.isHtmlCompositingRoot, `${sel} must be a promoted HTML root`).toBe(true);
    }

    // All 10 hoisted SVG targets (5 rays, 4 skyline tiers, 1 lantern) MUST now be
    // top-level sibling <svg> layers (svgNestingDepth === 0, zero unhoisted SVG children).
    for (const sel of HOIST_CANDIDATE_TARGETS) {
      const rec = liveAudit.get(sel)!;
      expect(["svg", "div"]).toContain(rec.tag);
      expect(rec.svgNestingDepth, `${sel} must be hoisted out of parent <svg>`).toBe(0);
      expect(rec.requiresHoistForEdgeCompositor, `${sel} must promote cleanly in Edge compositor`).toBe(false);
    }

    // Validate the hoisted HTML-level <svg> structure directly against auditArrivalMarkupLayers()
    const hoistedFixtureHtml = `
      <div id="arrival">
        <div class="arrival-sky-night"></div>
        <div class="arrival-parchment-wrap"><div class="arrival-parchment-sky"></div></div>
        <div class="arrival-dawn-band"></div>
        <div class="arrival-sun-clip">
          <div class="arrival-sun-corona"></div>
          <div class="arrival-sun-svg">
            <svg class="sun-ray sun-ray-1" viewBox="0 -22 1024 285"><path id="ray-1" d="M0 0" /></svg>
            <svg class="sun-ray sun-ray-2" viewBox="0 -22 1024 285"><path id="ray-2" d="M0 0" /></svg>
            <svg class="sun-ray sun-ray-3" viewBox="0 -22 1024 285"><path id="ray-3" d="M0 0" /></svg>
            <svg class="sun-ray sun-ray-4" viewBox="0 -22 1024 285"><path id="ray-4" d="M0 0" /></svg>
            <svg class="sun-ray sun-ray-5" viewBox="0 -22 1024 285"><path id="ray-5" d="M0 0" /></svg>
            <svg class="arrival-sun-disc" viewBox="0 -22 1024 285"><circle id="sun-disc" cx="505.14" cy="207.86" r="39.82" /></svg>
          </div>
        </div>
        <div class="arrival-skyline-wrap">
          <svg class="arrival-skyline-svg" viewBox="0 0 1920 240"><path id="skyline-near" d="M0 0" /></svg>
          <svg id="skyline-lit-1" class="arrival-skyline-layer skyline-lit" viewBox="0 0 1920 240"><path d="M0 0" /></svg>
          <svg id="skyline-lit-2" class="arrival-skyline-layer skyline-lit" viewBox="0 0 1920 240"><path d="M0 0" /></svg>
          <svg id="skyline-lit-3" class="arrival-skyline-layer skyline-lit" viewBox="0 0 1920 240"><path d="M0 0" /></svg>
          <svg id="skyline-lit-4" class="arrival-skyline-layer skyline-lit" viewBox="0 0 1920 240"><path d="M0 0" /></svg>
          <svg id="skyline-lantern" class="arrival-skyline-layer" viewBox="0 0 1920 240"><circle cx="1674" cy="108" r="4" /></svg>
        </div>
        <div class="arrival-living-layer"></div>
        <div class="arrival-water"><div class="arrival-water-glint"></div></div>
        <div class="arrival-horizon-wrap">
          <div class="arrival-horizon-line arrival-horizon-line--l"></div>
          <div class="arrival-horizon-line arrival-horizon-line--r"></div>
        </div>
      </div>
      <script type="module" src="/src/boot.ts"></script>
    `;

    const hoistedAudit = auditArrivalMarkupLayers(hoistedFixtureHtml);
    expect(hoistedAudit.size).toBe(ALL_LOADING_TARGETS.length);
    for (const sel of ALL_LOADING_TARGETS) {
      const rec = hoistedAudit.get(sel)!;
      expect(rec.svgNestingDepth, `Hoisted ${sel} must sit at HTML root (depth 0)`).toBe(0);
      expect(rec.isHtmlCompositingRoot, `Hoisted ${sel} must be compositor-promotable`).toBe(true);
      expect(rec.requiresHoistForEdgeCompositor).toBe(false);
    }

    // Confirm real `beginGameArrival()` binds identically onto hoisted HTML-level `<svg>` elements with 0 JS changes
    const hoistedDom = createMockArrivalDom("hoisted-html-svg");
    vi.stubGlobal("location", { search: "" });
    vi.stubGlobal("requestAnimationFrame", vi.fn(() => 1));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    vi.stubGlobal("window", {
      setTimeout, clearTimeout, matchMedia: () => ({ matches: false }),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal("document", {
      getElementById: (id: string) => (id === "arrival" ? hoistedDom.panel : null),
      body: { appendChild: vi.fn() },
    });

    beginGameArrival();
    expect(hoistedDom.animations.length).toBe(ALL_LOADING_TARGETS.length);
    for (const sel of HOIST_CANDIDATE_TARGETS) {
      const rec = hoistedDom.animations.find((a) => a.target === sel);
      expect(rec, `Hoisted ${sel} failed to bind WAAPI timeline`).toBeDefined();
      expect(rec!.tag).toBe("svg");
    }
    assertTransformOpacityOnly(hoistedDom.animations);
  });

  it("enforces zero mix-blend-mode, zero forced layout reads, zero external font requests, and compositor hints", () => {
    // 1. Zero mix-blend-mode over WebGL canvas in arrival critical styles and arrival.css
    expect(indexHtml.toLowerCase()).not.toContain("mix-blend-mode");
    expect(arrivalCss.toLowerCase()).not.toContain("mix-blend-mode");

    // 2. Zero forced layout reads (getBoundingClientRect / offsetWidth / offsetHeight) in arrival.ts
    expect(arrivalSrc).not.toContain("getBoundingClientRect");
    expect(arrivalSrc).not.toContain("offsetWidth");
    expect(arrivalSrc).not.toContain("offsetHeight");

    // 3. Zero third-party font requests in index.html (Fable §7 cold-load gate)
    expect(indexHtml).not.toContain("fonts.googleapis.com");
    expect(indexHtml).not.toContain("fonts.gstatic.com");

    // 4. Classical Roman unified-horizon skyline + living micro-movements + zero % flank clutter
    expect(arrivalCss.length).toBeGreaterThan(200);
    expect(indexHtml).toContain('class="arrival-skyline-svg"');
    expect(indexHtml).toContain('class="arrival-birds"');
    expect(indexHtml).toContain('class="arrival-flags"');
    expect(indexHtml).toContain('class="arrival-smoke-puff');
    expect(indexHtml).toContain('class="arrival-water-glint"');
    expect(indexHtml).not.toContain('class="arrival-pct"');
    expect(indexHtml).toContain('class="arrival-scale"');
    expect(indexHtml).toContain('top:var(--horizon-y)');
    expect(indexHtml).not.toContain("arrival-horizon-pct");
    expect(arrivalCss).toContain("@keyframes eridu-bird-arc-left");
    expect(arrivalCss).toContain("@keyframes eridu-flag-sway-a");
    expect(arrivalCss).not.toContain("@keyframes eridu-beacon-breathe");
    expect(arrivalCss).toContain("@keyframes eridu-smoke-drift");
    expect(arrivalCss).toContain("prefers-reduced-motion: reduce");

    // 5. Will-change compositor hints on all core arrival layers
    expect(indexHtml).toContain(".arrival-sky-night{");
    expect(indexHtml).toContain("will-change:opacity");
    expect(indexHtml).toContain("will-change:transform,opacity");
    expect(indexHtml).toContain("will-change:transform");

    // 6. Dawn terminology only (never user-facing dusk)
    expect(indexHtml.toLowerCase()).not.toContain("dusk");
    expect(arrivalSrc.toLowerCase()).not.toContain("dusk");
  });
});
