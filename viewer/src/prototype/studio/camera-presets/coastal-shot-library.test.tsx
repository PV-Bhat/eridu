/// <reference types="vite/client" />
import { render, type ComponentChildren } from "preact";
import { act } from "preact/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { computeEpisodeRenderPlan } from "../../episode/cinema-render-plan";
import { ATMOSPHERE_IDS } from "../../living-city";
import {
  evaluateStoryboardAtTime,
  getStoryboardDurationSec,
  isValidStoryboardCameraTarget,
  validateStoryboard,
  type EriduStoryboardV1,
} from "../../storyboard";
import { coastalPlan } from "../../world-plan";
import {
  ACT2_RECORD_SCOPE_NOTICE,
  buildCinemaRenderCommandForShot,
  COASTAL_SHOT_LIBRARY,
  DAWN_ATMOSPHERE_META,
  exportCoastalReelStoryboard,
  exportCoastalShotStoryboard,
  filterCoastalShots,
  formatCoastalShotFilename,
  getCoastalShotById,
  resolveCoastalShotCamera,
  serializeCoastalStoryboardJson,
  type CoastalShotPreset,
  type ResolvedCoastalShotCamera,
} from "./coastal-shot-library";
import { CoastalShotPicker } from "./coastal-shot-picker";
import librarySource from "./coastal-shot-library.ts?raw";
import pickerSource from "./coastal-shot-picker.tsx?raw";

/* ───────────────────── Zero-Dependency Micro-DOM Harness for Preact 11 ───────────────────── */

interface MicroListener {
  fn: (event: MicroEvent) => void;
}

interface MicroEvent {
  type: string;
  key?: string;
  target: MicroElement;
  currentTarget: MicroElement;
  defaultPrevented: boolean;
  preventDefault: () => void;
  stopPropagation: () => void;
}

class MicroTextNode {
  readonly nodeType = 3;
  parentNode: MicroElement | null = null;
  data: string;

  constructor(text: string) {
    this.data = String(text);
  }

  get textContent(): string {
    return this.data;
  }

  get nextSibling(): MicroNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx >= 0 ? (this.parentNode.childNodes[idx + 1] ?? null) : null;
  }

  remove(): void {
    this.parentNode?.removeChild(this);
  }
}

type MicroNode = MicroElement | MicroTextNode;

class MicroElement {
  readonly nodeType = 1;
  readonly localName: string;
  readonly tagName: string;
  readonly namespaceURI: string;
  readonly ownerDocument: MicroDocument;
  parentNode: MicroElement | null = null;
  readonly childNodes: MicroNode[] = [];
  readonly attrMap = new Map<string, string>();
  readonly listeners = new Map<string, MicroListener[]>();
  readonly style: Record<string, string | ((k: string, v: string) => void)> = {
    cssText: "",
    setProperty: (k: string, v: string) => {
      this.style[k] = v;
    },
  };
  tabIndex?: number;
  className = "";

  constructor(ownerDocument: MicroDocument, namespaceURI: string, localName: string) {
    this.ownerDocument = ownerDocument;
    this.namespaceURI = namespaceURI;
    this.localName = localName;
    this.tagName = localName.toUpperCase();
  }

  get firstChild(): MicroNode | null {
    return this.childNodes[0] ?? null;
  }

  get nextSibling(): MicroNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx >= 0 ? (this.parentNode.childNodes[idx + 1] ?? null) : null;
  }

  get textContent(): string {
    return this.childNodes.map((c) => c.textContent).join("");
  }

  set textContent(val: string) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes.length = 0;
    if (val) {
      this.appendChild(this.ownerDocument.createTextNode(val));
    }
  }

  setAttribute(name: string, value: unknown): void {
    const str = String(value);
    this.attrMap.set(name, str);
    if (name === "class") this.className = str;
  }

  getAttribute(name: string): string | null {
    if (name === "class" && !this.attrMap.has("class") && this.className) {
      return this.className;
    }
    return this.attrMap.get(name) ?? null;
  }

  removeAttribute(name: string): void {
    this.attrMap.delete(name);
    if (name === "class") this.className = "";
  }

  insertBefore<T extends MicroNode>(node: T, ref: MicroNode | null): T {
    if (node.parentNode) node.parentNode.removeChild(node);
    node.parentNode = this;
    if (!ref) {
      this.childNodes.push(node);
    } else {
      const idx = this.childNodes.indexOf(ref);
      if (idx >= 0) this.childNodes.splice(idx, 0, node);
      else this.childNodes.push(node);
    }
    return node;
  }

  appendChild<T extends MicroNode>(node: T): T {
    return this.insertBefore(node, null);
  }

  removeChild<T extends MicroNode>(node: T): T {
    const idx = this.childNodes.indexOf(node);
    if (idx >= 0) {
      this.childNodes.splice(idx, 1);
      node.parentNode = null;
    }
    return node;
  }

  remove(): void {
    this.parentNode?.removeChild(this);
  }

  addEventListener(type: string, fn: (event: MicroEvent) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push({ fn });
    this.listeners.set(type, list);
  }

  removeEventListener(type: string, fn: (event: MicroEvent) => void): void {
    const list = this.listeners.get(type);
    if (!list) return;
    const idx = list.findIndex((item) => item.fn === fn);
    if (idx >= 0) list.splice(idx, 1);
  }

  dispatch(type: string, init?: { key?: string }): MicroEvent {
    const ev: MicroEvent = {
      type,
      key: init?.key,
      target: this,
      currentTarget: this,
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
      stopPropagation() {
        // noop for unit dispatch
      },
    };
    const list = this.listeners.get(type) ?? [];
    for (const entry of [...list]) {
      entry.fn.call(this, ev);
    }
    return ev;
  }
}

class MicroDocument {
  readonly nodeType = 9;
  readonly documentElement: MicroElement;

  constructor() {
    this.documentElement = new MicroElement(this, "http://www.w3.org/1999/xhtml", "html");
  }

  createElementNS(ns: string, tag: string): MicroElement {
    return new MicroElement(this, ns, tag);
  }

  createElement(tag: string): MicroElement {
    return new MicroElement(this, "http://www.w3.org/1999/xhtml", tag);
  }

  createTextNode(text: string): MicroTextNode {
    return new MicroTextNode(text);
  }
}

function findAll(root: MicroElement, pred: (el: MicroElement) => boolean): MicroElement[] {
  const out: MicroElement[] = [];
  const walk = (node: MicroNode) => {
    if (node instanceof MicroElement) {
      if (pred(node)) out.push(node);
      for (const child of node.childNodes) walk(child);
    }
  };
  walk(root);
  return out;
}

function findByTestId(root: MicroElement, testId: string): MicroElement | undefined {
  return findAll(root, (el) => el.getAttribute("data-testid") === testId)[0];
}

const mountedContainers: MicroElement[] = [];

function mount(vnode: ComponentChildren): MicroElement {
  const doc = new MicroDocument();
  const container = doc.createElement("div");
  mountedContainers.push(container);
  act(() => {
    render(vnode, container as unknown as Element);
  });
  return container;
}

afterEach(() => {
  while (mountedContainers.length > 0) {
    const c = mountedContainers.pop()!;
    act(() => {
      render(null, c as unknown as Element);
    });
  }
  vi.restoreAllMocks();
});

/* ───────────────────── 1. Library & coastalPlan(N) Geometry Tests ───────────────────── */

describe("Coastal Shot Library — 14 Director & Human-Scale Presets & coastalPlan(N) Semantics", () => {
  it("defines 14 unique semantic coastal & human-scale presets covering all signature shots and all 5 Dawn atmospheres", () => {
    expect(COASTAL_SHOT_LIBRARY).toHaveLength(14);

    const ids = new Set(COASTAL_SHOT_LIBRARY.map((s) => s.id));
    expect(ids.size).toBe(14);
    expect(COASTAL_SHOT_LIBRARY.map((s) => s.index)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14,
    ]);

    const titles = new Set(COASTAL_SHOT_LIBRARY.map((s) => s.title));
    for (const requiredTitle of [
      "Dawn Over Cape Lighthouse",
      "Seafront Promenade Sweep",
      "Grand Canal Basin Reveal",
      "Citadel Terrace Ascent",
      "Harbor Shipping Lanes",
      "Agent District Macro",
      "Act II Clockwork Dawn Orbit",
      "Wide Coastal Archipelago",
      "Street Promenade",
      "Forum Plaza",
    ]) {
      expect(titles.has(requiredTitle)).toBe(true);
    }

    // All 5 canonical Dawn atmospheres are represented
    const usedAtms = new Set(COASTAL_SHOT_LIBRARY.map((s) => s.atmosphere));
    for (const atmId of ATMOSPHERE_IDS) {
      expect(usedAtms.has(atmId)).toBe(true);
      expect(DAWN_ATMOSPHERE_META[atmId]).toBeDefined();
    }

    // Zero literal coordinate tuples inside preset definitions (Blueprint §4.5)
    for (const shot of COASTAL_SHOT_LIBRARY) {
      expect(Array.isArray(shot.anchor)).toBe(false);
      expect(isValidStoryboardCameraTarget(shot.anchor)).toBe(true);
      expect(shot.durationSec).toBeGreaterThan(0);
      expect(shot.fovDeg[0]).toBeGreaterThanOrEqual(24);
      expect(shot.fovDeg[0]).toBeLessThanOrEqual(65);
      expect(shot.pitchDeg[0]).toBeGreaterThanOrEqual(5);
      expect(shot.pitchDeg[0]).toBeLessThanOrEqual(82);
    }

    // Act II shot explicitly carries the mandatory frozen Day 100 honesty notice
    const act2Shot = getCoastalShotById("act2-clockwork-dawn-orbit");
    expect(act2Shot).toBeDefined();
    expect(act2Shot?.act).toBe(2);
    expect(act2Shot?.act2Notice).toBe(ACT2_RECORD_SCOPE_NOTICE);

    // Human-scale low-altitude eye-level presets (street_promenade & forum_plaza)
    const promenade = getCoastalShotById("street_promenade");
    const forum = getCoastalShotById("forum_plaza");
    expect(promenade).toBeDefined();
    expect(promenade?.title).toBe("Street Promenade");
    expect(promenade?.distanceMode).toBe("eye_level");
    expect(promenade?.pitchDeg[0]).toBeLessThanOrEqual(7);
    expect(forum).toBeDefined();
    expect(forum?.title).toBe("Forum Plaza");
    expect(forum?.distanceMode).toBe("eye_level");
    expect(forum?.pitchDeg[0]).toBeLessThanOrEqual(7);
  });

  it("keeps human-scale eye-level presets at low altitude across N = 1..140", () => {
    for (const n of [1, 5, 20, 60, 140]) {
      const plan = coastalPlan(n, 38, 1337);
      const promenade = resolveCoastalShotCamera(getCoastalShotById("street_promenade")!, { plan });
      const forum = resolveCoastalShotCamera(getCoastalShotById("forum_plaza")!, { plan });

      expect(promenade.distanceRange).toEqual([32, 24]);
      expect(promenade.startPose.pos[1]).toBeGreaterThanOrEqual(3.5);
      expect(promenade.startPose.pos[1]).toBeLessThanOrEqual(7.5);
      expect(promenade.endPose.pos[1]).toBeLessThanOrEqual(7.5);

      expect(forum.distanceRange).toEqual([36, 26]);
      expect(forum.startPose.pos[1]).toBeGreaterThanOrEqual(3.5);
      expect(forum.startPose.pos[1]).toBeLessThanOrEqual(8);
      expect(forum.endPose.pos[1]).toBeLessThanOrEqual(8);
    }
  });

  it("scales camera targets and distances accurately across coastalPlan(N) for N = 1..140", () => {
    const seatCounts = [1, 5, 10, 20, 50, 100, 140] as const;
    const capeShot = getCoastalShotById("dawn-cape-lighthouse")!;
    const macroShot = getCoastalShotById("wide-coastal-archipelago")!;

    let prevCapeDist = 0;
    for (const n of seatCounts) {
      const plan = coastalPlan(n, 38, 1337);
      const capeResolved = resolveCoastalShotCamera(capeShot, { plan });

      // Cape lighthouse target tracks coastalPlan(N).anchors.lighthouse exactly
      expect(capeResolved.planR).toBeCloseTo(plan.R, 1);
      expect(capeResolved.targetPos[0]).toBeCloseTo(plan.anchors.lighthouse.x, 1);
      expect(capeResolved.targetPos[2]).toBeCloseTo(plan.anchors.lighthouse.z, 1);
      expect(capeResolved.distanceRange[0]).toBeGreaterThan(prevCapeDist);
      prevCapeDist = capeResolved.distanceRange[0];

      // Wide Coastal Archipelago obeys Fable §4.2 macro distance law clamp(2.3*R, 458, 2.6*R) capped for cinema
      const macroResolved = resolveCoastalShotCamera(macroShot, { plan });
      const expectedMacroStart = Math.min(1180, Math.min(2.6 * plan.R, Math.max(458, 2.3 * plan.R)));
      expect(macroResolved.distanceRange[0]).toBeCloseTo(expectedMacroStart, 1);

      // Every preset produces finite 3D start/end camera poses above sea level
      for (const shot of COASTAL_SHOT_LIBRARY) {
        const res = resolveCoastalShotCamera(shot, { plan });
        expect(res.distanceRange[0]).toBeGreaterThanOrEqual(24);
        expect(res.distanceRange[0]).toBeLessThanOrEqual(1180);
        expect(res.distanceRange[1]).toBeGreaterThanOrEqual(24);
        expect(res.distanceRange[1]).toBeLessThanOrEqual(1180);
        for (const v of [...res.startPose.pos, ...res.startPose.target, ...res.endPose.pos, ...res.endPose.target]) {
          expect(Number.isFinite(v)).toBe(true);
        }
        expect(res.startPose.pos[1]).toBeGreaterThanOrEqual(3.5);
        expect(res.endPose.pos[1]).toBeGreaterThanOrEqual(3.5);
      }
    }
  });
});

/* ───────────────────── 2. EriduStoryboardV1 Export & eridu-cinema-render Parity ───────────────────── */

describe("EriduStoryboardV1 Export & eridu-cinema-render Compatibility", () => {
  it("exports all 14 shots to strictly valid EriduStoryboardV1 JSON ready for 4K and 1080p capture", () => {
    for (const shot of COASTAL_SHOT_LIBRARY) {
      const sb4k = exportCoastalShotStoryboard(shot, {
        runId: "astra-castle-n20-02",
        nSeats: 20,
        preset: "4k",
        fps: 30,
      });

      const validation = validateStoryboard(sb4k);
      expect(validation.ok).toBe(true);
      expect(sb4k.version).toBe(1);
      expect(sb4k.width).toBe(3840);
      expect(sb4k.height).toBe(2160);
      expect(sb4k.fps).toBe(30);
      expect(sb4k.renderTier).toBe("cinema_4k");
      expect(sb4k.shots).toHaveLength(1);

      // Serialized JSON round-trips through JSON.parse + validateStoryboard cleanly
      const json = serializeCoastalStoryboardJson(sb4k);
      const reparsed = JSON.parse(json) as unknown;
      expect(validateStoryboard(reparsed).ok).toBe(true);

      // Zero forbidden copy inside exported storyboard JSON
      expect(json).not.toMatch(new RegExp("#e884" + "6b", "i"));
      expect(json).not.toMatch(new RegExp("\\bdu" + "sk\\b", "i"));
      expect(json).not.toMatch(new RegExp("Open" + "ERiDU|Open" + "Eridu"));

      // Deterministic frame evaluation at start, mid, and end timestamps
      const totalDur = getStoryboardDurationSec(sb4k);
      expect(totalDur).toBe(shot.durationSec);
      for (const t of [0, totalDur * 0.5, totalDur]) {
        const frame = evaluateStoryboardAtTime(sb4k, t);
        expect(frame.shotId).toBe(shot.id);
        expect(frame.view).toBe(shot.view);
        expect(Number.isFinite(frame.camera.distance)).toBe(true);
        expect(Number.isFinite(frame.camera.fovDeg)).toBe(true);
      }

      // Compatible with eridu-cinema-render (`computeEpisodeRenderPlan`)
      const plan4k = computeEpisodeRenderPlan(sb4k, { preset: "4k", fps: 30 });
      expect(plan4k.kind).toBe("storyboard");
      expect(plan4k.width).toBe(3840);
      expect(plan4k.height).toBe(2160);
      expect(plan4k.frameCount).toBe(Math.round(shot.durationSec * 30));

      // 1080p export variant also validates
      const sb1080 = exportCoastalShotStoryboard(shot.id, { preset: "1080p", fps: 24 });
      expect(validateStoryboard(sb1080).ok).toBe(true);
      expect(sb1080.width).toBe(1920);
      expect(sb1080.height).toBe(1080);
      expect(sb1080.fps).toBe(24);
    }

    // Curtain sweep & Act II metadata preserve exact semantics
    const curtainSb = exportCoastalShotStoryboard("last-thought-curtain-sweep");
    const midCurtain = evaluateStoryboardAtTime(curtainSb, 6.5);
    expect(midCurtain.curtain.enabled).toBe(true);
    expect(midCurtain.curtain.leftView).toBe("city");
    expect(midCurtain.curtain.rightView).toBe("awake");
    expect(midCurtain.ceremony).toBe("last_thought");

    const act2Sb = exportCoastalShotStoryboard("act2-clockwork-dawn-orbit");
    expect(act2Sb.subtitle).toContain(ACT2_RECORD_SCOPE_NOTICE);
    const lateAct2 = evaluateStoryboardAtTime(act2Sb, 12);
    expect(lateAct2.act2Day).toBeGreaterThan(100);
  });

  it("exports a full 14-shot multi-scene Coastal Director Reel and valid CLI render commands", () => {
    const reel = exportCoastalReelStoryboard(undefined, {
      runId: "astra-castle-n20-02",
      nSeats: 20,
      preset: "4k",
      fps: 30,
    });
    expect(validateStoryboard(reel).ok).toBe(true);
    expect(reel.shots).toHaveLength(14);
    expect(reel.titleCards).toHaveLength(14);

    const expectedDuration = COASTAL_SHOT_LIBRARY.reduce((sum, s) => sum + s.durationSec, 0);
    expect(getStoryboardDurationSec(reel)).toBe(expectedDuration);

    const plan = computeEpisodeRenderPlan(reel, { preset: "4k", fps: 30 });
    expect(plan.frameCount).toBe(expectedDuration * 30);

    const cape = getCoastalShotById("dawn-cape-lighthouse")!;
    const fname = formatCoastalShotFilename(cape, "astra-castle-n20-02");
    expect(fname).toBe("astra-castle-n20-02-dawn-cape-lighthouse.storyboard.json");
    expect(buildCinemaRenderCommandForShot(cape, { runId: "astra-castle-n20-02" })).toBe(
      `node scripts/render-episode-4k.mjs ./${fname} --preset 4k --fps 30`,
    );

    expect(filterCoastalShots("act2")).toHaveLength(1);
    expect(filterCoastalShots("all", "synthwave_dawn")).toHaveLength(2);
  });
});

/* ───────────────────── 3. CoastalShotPicker DOM & Interaction Tests ───────────────────── */

describe("CoastalShotPicker — Dawn Studio Grid, SVG Wireframes & Actions", () => {
  it("renders all 14 shot cards with rule-of-thirds/horizon SVG wireframes and strictly ONE Dawn Orange primary CTA", () => {
    const onApplyShot = vi.fn<(shot: CoastalShotPreset, resolved: ResolvedCoastalShotCamera) => void>();
    const onExportStoryboard = vi.fn<
      (sb: EriduStoryboardV1, json: string, shot: CoastalShotPreset, filename: string) => void
    >();

    const root = mount(
      <CoastalShotPicker
        nSeats={20}
        runId="astra-castle-n20-02"
        theme="light"
        onApplyShot={onApplyShot}
        onExportStoryboard={onExportStoryboard}
      />,
    );

    // Header coastalPlan(20) stamp shows exact R = 364m
    expect(findByTestId(root, "csp-plan-stamp")?.textContent).toContain("N=20");
    expect(findByTestId(root, "csp-plan-stamp")?.textContent).toContain("R=364m");
    expect(findByTestId(root, "csp-plan-stamp")?.textContent).toContain("14 shots");

    // 14 shot cards and 14 accessible SVG wireframes with rule-of-thirds + horizon sightlines
    const cards = findAll(root, (el) => el.localName === "article" && el.getAttribute("data-shot-id") !== null);
    expect(cards).toHaveLength(14);

    const svgs = findAll(root, (el) => el.localName === "svg" && el.getAttribute("role") === "img");
    expect(svgs).toHaveLength(14);
    expect(findAll(root, (el) => el.getAttribute("data-wireframe-thirds") === "true")).toHaveLength(14);
    expect(findAll(root, (el) => el.getAttribute("data-wireframe-horizon") === "true")).toHaveLength(14);
    expect(findAll(root, (el) => el.getAttribute("data-wireframe-sightline") === "true")).toHaveLength(14);

    // Blueprint §0: Strictly ONE Dawn Orange primary CTA button visible at rest
    const primaryCtas = findAll(root, (el) => el.getAttribute("data-primary-cta") === "true");
    expect(primaryCtas).toHaveLength(1);
    expect(primaryCtas[0]?.getAttribute("data-testid")).toBe("csp-apply-dawn-cape-lighthouse");

    // Act II honesty caption renders on the Act II shot
    const act2Notice = findByTestId(root, "csp-act2-notice-act2-clockwork-dawn-orbit");
    expect(act2Notice?.textContent).toContain(ACT2_RECORD_SCOPE_NOTICE);
  });

  it("supports category/atmosphere filtering, Apply camera, and 1-click Export Storyboard JSON callbacks", () => {
    const onApplyShot = vi.fn<(shot: CoastalShotPreset, resolved: ResolvedCoastalShotCamera) => void>();
    const onExportStoryboard = vi.fn<
      (sb: EriduStoryboardV1, json: string, shot: CoastalShotPreset, filename: string) => void
    >();
    const onClose = vi.fn();

    const root = mount(
      <CoastalShotPicker
        nSeats={100}
        runId="astra-castle-n20-02"
        focusSeat="Agent-17"
        theme="dark"
        onApplyShot={onApplyShot}
        onExportStoryboard={onExportStoryboard}
        onClose={onClose}
      />,
    );

    // N=100 coastalPlan radius R = 640m
    expect(findByTestId(root, "csp-plan-stamp")?.textContent).toContain("N=100");
    expect(findByTestId(root, "csp-plan-stamp")?.textContent).toContain("R=640m");

    // Click "Apply camera" on Agent District Macro -> receives focusSeat override & N=100 plan
    const applyMacro = findByTestId(root, "csp-apply-agent-district-macro");
    expect(applyMacro).toBeDefined();
    act(() => {
      applyMacro!.dispatch("click");
    });

    expect(onApplyShot).toHaveBeenCalledTimes(1);
    const [appliedShot, appliedResolved] = onApplyShot.mock.calls[0]!;
    expect(appliedShot.id).toBe("agent-district-macro");
    expect(appliedResolved.nSeats).toBe(100);
    expect(appliedResolved.planR).toBe(640);
    expect(appliedResolved.anchor).toBe("seat:Agent-17");

    // Active primary CTA moved cleanly to Agent District Macro (still strictly 1 CTA)
    const activePrimary = findAll(root, (el) => el.getAttribute("data-primary-cta") === "true");
    expect(activePrimary).toHaveLength(1);
    expect(activePrimary[0]?.getAttribute("data-testid")).toBe("csp-apply-agent-district-macro");

    // Click "Export Storyboard JSON" on Seafront Promenade Sweep -> emits validated EriduStoryboardV1
    const exportBtn = findByTestId(root, "csp-export-seafront-promenade-sweep");
    expect(exportBtn?.textContent).toBe("Export Storyboard JSON");
    act(() => {
      exportBtn!.dispatch("click");
    });

    expect(onExportStoryboard).toHaveBeenCalledTimes(1);
    const [exportedSb, exportedJson, exportedShot, exportedFilename] = onExportStoryboard.mock.calls[0]!;
    expect(exportedShot.id).toBe("seafront-promenade-sweep");
    expect(exportedFilename).toBe("astra-castle-n20-02-seafront-promenade-sweep.storyboard.json");
    expect(validateStoryboard(exportedSb).ok).toBe(true);
    expect(validateStoryboard(JSON.parse(exportedJson)).ok).toBe(true);
    expect(findByTestId(root, "csp-export-seafront-promenade-sweep")?.textContent).toBe("Exported JSON");
    expect(findByTestId(root, "csp-cli-preview")?.textContent).toContain(exportedFilename);

    // Filter by category: Waterfront -> 5 shots; then Dawn atmosphere: Synthwave Dawn -> 0 -> reset
    act(() => {
      findByTestId(root, "csp-cat-waterfront")!.dispatch("click");
    });
    expect(findAll(root, (el) => el.localName === "article" && el.getAttribute("data-shot-id") !== null)).toHaveLength(5);

    act(() => {
      findByTestId(root, "csp-atm-synthwave_dawn")!.dispatch("click");
    });
    expect(findByTestId(root, "csp-empty")).toBeDefined();

    // Switch category back to All -> shows the 2 Synthwave Dawn shots
    act(() => {
      findByTestId(root, "csp-cat-all")!.dispatch("click");
    });
    expect(findAll(root, (el) => el.localName === "article" && el.getAttribute("data-shot-id") !== null)).toHaveLength(2);

    // Close button triggers onClose
    act(() => {
      findByTestId(root, "csp-close-btn")!.dispatch("click");
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("handles wireframe selection without premature apply, Escape key dismissal, and custom day/seat overrides", () => {
    const onApplyShot = vi.fn<(shot: CoastalShotPreset, resolved: ResolvedCoastalShotCamera) => void>();
    const onExportStoryboard = vi.fn<
      (sb: EriduStoryboardV1, json: string, shot: CoastalShotPreset, filename: string) => void
    >();
    const onClose = vi.fn();

    const keyListeners = new Set<(ev: { key: string; preventDefault: () => void }) => void>();
    const prevWindow = (globalThis as Record<string, unknown>).window;
    (globalThis as Record<string, unknown>).window = {
      addEventListener: (type: string, fn: (ev: { key: string; preventDefault: () => void }) => void) => {
        if (type === "keydown") keyListeners.add(fn);
      },
      removeEventListener: (type: string, fn: (ev: { key: string; preventDefault: () => void }) => void) => {
        if (type === "keydown") keyListeners.delete(fn);
      },
    };

    try {
      const root = mount(
        <CoastalShotPicker
          nSeats={20}
          runId="astra-castle-n20-02"
          onApplyShot={onApplyShot}
          onExportStoryboard={onExportStoryboard}
          onClose={onClose}
        />,
      );

      // Clicking wireframe button selects shot #3 without invoking onApplyShot
      const canalCard = findByTestId(root, "csp-card-grand-canal-basin-reveal")!;
      const wfBtn = findAll(canalCard, (el) => el.localName === "button" && (el.getAttribute("class") ?? "").includes("csp-wireframe-btn"))[0]!;
      act(() => {
        wfBtn.dispatch("click");
      });
      expect(onApplyShot).not.toHaveBeenCalled();
      expect(findByTestId(root, "csp-card-grand-canal-basin-reveal")?.getAttribute("data-selected")).toBe("true");
      expect(findByTestId(root, "csp-active-telemetry")?.textContent).toContain("Grand Canal Basin Reveal");

      // Pressing Escape invokes onClose
      let prevented = false;
      act(() => {
        for (const fn of [...keyListeners]) {
          fn({ key: "Escape", preventDefault: () => { prevented = true; } });
        }
      });
      expect(prevented).toBe(true);
      expect(onClose).toHaveBeenCalledTimes(1);

      // dayOverride & seatOverride export cleanly and validate
      const overridden = exportCoastalShotStoryboard("agent-district-macro", {
        runId: "astra-castle-n20-02",
        seatOverride: "Agent-9",
        dayOverride: 77,
        includeTitleCard: false,
      });
      expect(validateStoryboard(overridden).ok).toBe(true);
      expect(overridden.shots[0]?.day).toBe(77);
      expect(overridden.shots[0]?.camera.target).toBe("seat:Agent-9");
      expect(overridden.shots[0]?.stageFocusSeat).toBe("Agent-9");
      expect(overridden.titleCards).toBeUndefined();

      // Unmounting cleans up the window Escape key listener with zero leak
      act(() => {
        render(null, root as unknown as Element);
      });
      expect(keyListeners.size).toBe(0);
    } finally {
      (globalThis as Record<string, unknown>).window = prevWindow;
    }
  });
});

/* ───────────────────── 4. Owner Dawn Override (#423) & Blueprint §0 Guardrails ───────────────────── */

describe("Dawn Palette & Copy Guardrails (#423 + Blueprint §0)", () => {
  async function readSiblingCss(): Promise<string> {
    const fsSpec: string = "node:fs";
    const fsMod = (await import(/* @vite-ignore */ fsSpec)) as {
      readFileSync: (path: URL, encoding: "utf8") => string;
    };
    return fsMod.readFileSync(new URL("./coastal-shot-picker.css", import.meta.url), "utf8");
  }

  it("enforces zero retired coral, zero legacy night naming, zero platform brand misspellings, zero pills, and zero uppercase transforms", async () => {
    const cssSource = await readSiblingCss();
    const forbiddenCoral = new RegExp("#e884" + "6b", "i");
    const forbiddenDawnWord = new RegExp("\\bdu" + "sk\\b", "i");
    const forbiddenBrandSpelling = new RegExp("Open" + "ERiDU|Open" + "Eridu");
    const sources = [
      { name: "coastal-shot-library.ts", content: librarySource },
      { name: "coastal-shot-picker.tsx", content: pickerSource },
      { name: "coastal-shot-picker.css", content: cssSource },
    ];

    for (const { content } of sources) {
      expect(content.length).toBeGreaterThan(200);
      expect(content).not.toMatch(forbiddenCoral);
      expect(content).not.toMatch(forbiddenDawnWord);
      expect(content).not.toMatch(forbiddenBrandSpelling);
      expect(content).not.toMatch(/border-radius:\s*999/);
      expect(content).not.toMatch(/text-transform:\s*uppercase/i);
      expect(content).not.toMatch(/animate-pulse/);
    }

    // Verify canonical Archival Parchment / Nocturnal Folio / Dawn Orange / Lapis tokens in CSS
    expect(cssSource).toContain("#f5efe3");
    expect(cssSource).toContain("#faf6ee");
    expect(cssSource).toContain("#121826");
    expect(cssSource).toContain("#182033");
    expect(cssSource).toContain("#f08a45");
    expect(cssSource).toContain("#24476e");
    expect(cssSource).toContain("Newsreader");
    expect(cssSource).toContain("Inter");
    expect(cssSource).toContain("IBM Plex Mono");
  });
});
