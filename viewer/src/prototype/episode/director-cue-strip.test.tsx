import { render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ep1Json from "../../../public/episodes/ep1.json";
import { parseEpisodeRenderArgs } from "./cinema-render-plan";
import {
  buildEpisodeRenderCommand,
  DirectorCueStrip,
  formatCameraAnchorLabel,
  formatDawnAtmosphereLabel,
  resolveChapterCameraAnchor,
} from "./director-cue-strip";
import type { EpisodeManifestV1 } from "./episode-manifest";

const EP1 = ep1Json as unknown as EpisodeManifestV1;

// ---------------------------------------------------------------------------
// Minimal zero-dependency DOM shim for Preact 11 in Node Vitest
// ---------------------------------------------------------------------------

type Listener = (ev: FakeEvent) => void;

interface FakeEvent {
  type: string;
  target: unknown;
  currentTarget?: unknown;
  defaultPrevented: boolean;
  preventDefault(): void;
  stopPropagation(): void;
}

function makeEvent(type: string, target: unknown = null): FakeEvent {
  const ev: FakeEvent = {
    type,
    target,
    defaultPrevented: false,
    preventDefault() {
      ev.defaultPrevented = true;
    },
    stopPropagation() {},
  };
  return ev;
}

class FakeNode {
  nodeType: number;
  nodeName: string;
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  private _data = "";
  listeners = new Map<string, Set<Listener>>();

  constructor(nodeType: number, nodeName: string, data = "") {
    this.nodeType = nodeType;
    this.nodeName = nodeName;
    this._data = data;
  }

  get data(): string {
    return this._data;
  }
  set data(v: string) {
    this._data = String(v ?? "");
  }
  get nodeValue(): string {
    return this._data;
  }
  set nodeValue(v: string) {
    this._data = String(v ?? "");
  }
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
  get nextSibling(): FakeNode | null {
    if (!this.parentNode) return null;
    const idx = this.parentNode.childNodes.indexOf(this);
    return idx >= 0 ? (this.parentNode.childNodes[idx + 1] ?? null) : null;
  }
  get textContent(): string {
    if (this.nodeType === 3) return this._data;
    return this.childNodes.map((c) => c.textContent).join("");
  }
  set textContent(v: string) {
    if (this.nodeType === 3) {
      this._data = String(v ?? "");
    } else {
      this.childNodes = v ? [new FakeNode(3, "#text", String(v))] : [];
      for (const c of this.childNodes) c.parentNode = this;
    }
  }

  appendChild<T extends FakeNode>(child: T): T {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  insertBefore<T extends FakeNode>(child: T, ref: FakeNode | null): T {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    if (!ref) {
      this.childNodes.push(child);
      return child;
    }
    const idx = this.childNodes.indexOf(ref);
    if (idx < 0) this.childNodes.push(child);
    else this.childNodes.splice(idx, 0, child);
    return child;
  }

  removeChild<T extends FakeNode>(child: T): T {
    const idx = this.childNodes.indexOf(child);
    if (idx >= 0) {
      this.childNodes.splice(idx, 1);
      child.parentNode = null;
    }
    return child;
  }

  remove(): void {
    this.parentNode?.removeChild(this);
  }

  addEventListener(type: string, fn: Listener): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(fn);
  }

  removeEventListener(type: string, fn: Listener): void {
    this.listeners.get(type)?.delete(fn);
  }

  dispatchEvent(ev: FakeEvent): boolean {
    if (!ev.target) ev.target = this;
    ev.currentTarget = this;
    const set = this.listeners.get(ev.type);
    if (set) {
      for (const fn of [...set]) fn.call(this, ev);
    }
    return !ev.defaultPrevented;
  }
}

class FakeElement extends FakeNode {
  tagName: string;
  localName: string;
  namespaceURI: string | null;
  attributes = new Map<string, string>();
  style: Record<string, string | number | ((k: string, v: string) => void)>;
  disabled = false;

  constructor(tag: string, ns: string | null = null) {
    super(1, ns ? tag : tag.toUpperCase());
    this.tagName = ns ? tag : tag.toUpperCase();
    this.localName = tag.toLowerCase();
    this.namespaceURI = ns;
    const styleObj: Record<string, string | number | ((k: string, v: string) => void)> = {
      setProperty(k: string, v: string) {
        styleObj[k] = v;
      },
    };
    this.style = styleObj;
  }

  get className(): string {
    return this.attributes.get("class") ?? "";
  }
  set className(v: string) {
    this.attributes.set("class", String(v ?? ""));
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, String(value));
    if (name === "disabled") this.disabled = true;
  }

  getAttribute(name: string): string | null {
    return this.attributes.has(name) ? (this.attributes.get(name) ?? "") : null;
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
    if (name === "disabled") this.disabled = false;
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }

  click(): void {
    if (this.disabled) return;
    this.dispatchEvent(makeEvent("click", this));
  }

  private matchesSimple(selector: string): boolean {
    const tokens = selector.match(/(?:\[[^\]]+\]|\.[A-Za-z0-9_-]+|[A-Za-z0-9_-]+)/g) ?? [];
    for (const tok of tokens) {
      if (tok.startsWith("[")) {
        const m = /^\[([^=\]]+)(?:="([^"]*)")?\]$/.exec(tok);
        if (!m) return false;
        const attr = m[1]!;
        const val = m[2];
        if (val === undefined) {
          if (!this.hasAttribute(attr)) return false;
        } else if (this.getAttribute(attr) !== val) {
          return false;
        }
      } else if (tok.startsWith(".")) {
        const cls = tok.slice(1);
        const list = this.className.split(/\s+/).filter(Boolean);
        if (!list.includes(cls)) return false;
      } else {
        if (this.localName !== tok.toLowerCase()) return false;
      }
    }
    return tokens.length > 0;
  }

  querySelectorAll(selector: string): FakeElement[] {
    const out: FakeElement[] = [];
    const visit = (node: FakeNode) => {
      for (const child of node.childNodes) {
        if (child instanceof FakeElement) {
          if (child.matchesSimple(selector)) out.push(child);
          visit(child);
        }
      }
    };
    visit(this);
    return out;
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

function installFakeDom() {
  const root = new FakeElement("div");
  const fakeDocument = {
    createElement: (tag: string) => new FakeElement(tag),
    createElementNS: (ns: string, tag: string) => new FakeElement(tag, ns),
    createTextNode: (text: string) => new FakeNode(3, "#text", text),
    body: root,
  };
  const g = globalThis as Record<string, unknown>;
  const prevDoc = g.document;
  g.document = fakeDocument;
  return {
    root,
    cleanup() {
      render(null, root as unknown as Element);
      g.document = prevDoc;
    },
  };
}

async function flushPreact(): Promise<void> {
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 15));
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("Studio DirectorCueStrip & 4K Render Command Panel (v12.3.0)", () => {
  let dom: ReturnType<typeof installFakeDom>;

  beforeEach(() => {
    dom = installFakeDom();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    dom.cleanup();
  });

  it("renders all 6 chapters of ep1.json with days, semantic anchors, Dawn atmospheres, captions, and evidence chips", () => {
    const onJumpChapter = vi.fn();
    const onOpenEvidence = vi.fn();

    render(
      <DirectorCueStrip
        manifest={EP1}
        activeChapterIndex={3}
        onJumpChapter={onJumpChapter}
        onOpenEvidence={onOpenEvidence}
      />,
      dom.root as unknown as Element,
    );

    const rows = dom.root.querySelectorAll(".dcs-chapter-row");
    expect(rows).toHaveLength(6);

    // Chapter 1: Act I, Days 1-33, authored coastal anchor, Dawn Rise -> Mediterranean Noon, 5 captions + 1 quote
    expect(dom.root.querySelector('[data-testid="dcs-days-1"]')?.textContent).toBe("Act I · Days 1–33");
    expect(dom.root.querySelector('[data-testid="dcs-anchor-1"]')?.textContent).toBe(
      formatCameraAnchorLabel(resolveChapterCameraAnchor(EP1.chapters[0]!)),
    );
    expect(dom.root.querySelector('[data-testid="dcs-atm-1"]')?.textContent).toBe("Dawn rise → Mediterranean noon");
    expect(dom.root.querySelector('[data-testid="dcs-captions-1"]')?.textContent).toBe("5 captions · 1 quote");

    // Chapter 2: authored/stepInside anchor matches manifest
    expect(dom.root.querySelector('[data-testid="dcs-anchor-2"]')?.textContent).toBe(
      formatCameraAnchorLabel(resolveChapterCameraAnchor(EP1.chapters[1]!)),
    );
    // Fallback when a chapter has empty shots array resolves stepInside seat or chapter default
    expect(resolveChapterCameraAnchor({ ...EP1.chapters[0]!, shots: [] })).toBe("citadel");
    expect(resolveChapterCameraAnchor({ ...EP1.chapters[1]!, shots: [] })).toBe("seat:Agent-14");

    // Chapter 3: Synthwave Dawn -> Dawn Rise (zero "Dusk" anywhere!)
    expect(dom.root.querySelector('[data-testid="dcs-anchor-3"]')?.textContent).toBe(
      formatCameraAnchorLabel(resolveChapterCameraAnchor(EP1.chapters[2]!)),
    );
    expect(dom.root.querySelector('[data-testid="dcs-atm-3"]')?.textContent).toBe("Synthwave Dawn → Dawn rise");
    expect(dom.root.textContent.toLowerCase()).not.toContain("dusk");

    // Chapter 6: Act II · Days 100-400
    expect(dom.root.querySelector('[data-testid="dcs-days-6"]')?.textContent).toBe("Act II · Days 100–400");

    // Clicking an evidence chip fires onOpenEvidence(ev.open, chapter)
    const ch3Ev1 = EP1.chapters[2]!.evidence[0]!;
    dom.root.querySelector(`[data-testid="dcs-ev-${ch3Ev1.id}"]`)?.click();
    expect(onOpenEvidence).toHaveBeenCalledTimes(1);
    expect(onOpenEvidence).toHaveBeenCalledWith(ch3Ev1.open, EP1.chapters[2]);

    // Clicking Jump to chapter on Chapter 3 fires onJumpChapter(3, 122)
    dom.root.querySelector('[data-testid="dcs-jump-3"]')?.click();
    expect(onJumpChapter).toHaveBeenCalledTimes(1);
    expect(onJumpChapter).toHaveBeenCalledWith(3, 122);
  });

  it("builds valid render-episode-4k.mjs CLI commands (round-tripped through parseEpisodeRenderArgs) and copies cleanly", async () => {
    const onCopyCommand = vi.fn();

    render(
      <DirectorCueStrip
        manifest={EP1}
        onJumpChapter={vi.fn()}
        onCopyCommand={onCopyCommand}
      />,
      dom.root as unknown as Element,
    );

    // Strictly one Dawn Orange CTA
    expect(dom.root.querySelectorAll('[data-featured-cta="true"]')).toHaveLength(1);

    const cmdText = () => dom.root.querySelector('[data-testid="dcs-render-command"]')?.textContent ?? "";
    const budgetText = () => dom.root.querySelector('[data-testid="dcs-render-budget"]')?.textContent ?? "";

    // Default: 4K 30fps with --vtt
    expect(cmdText()).toBe("node scripts/render-episode-4k.mjs public/episodes/ep1.json --preset 4k --fps 30 --vtt");
    expect(budgetText()).toContain("11,850 frames");
    expect(budgetText()).toContain("3840×2160");

    // Toggle 1080p, 24 fps, scope to Chapter 3, burn captions, ProRes, dry-run
    dom.root.querySelector('[data-testid="dcs-preset-1080p"]')?.click();
    dom.root.querySelector('[data-testid="dcs-fps-24"]')?.click();
    dom.root.querySelector('[data-testid="dcs-scope-3"]')?.click();
    dom.root.querySelector('[data-testid="dcs-flag-burn"]')?.click();
    dom.root.querySelector('[data-testid="dcs-flag-prores"]')?.click();
    dom.root.querySelector('[data-testid="dcs-flag-dry-run"]')?.click();
    await flushPreact();

    const expectedCmd =
      "node scripts/render-episode-4k.mjs public/episodes/ep1.json --preset 1080p --fps 24 --chapter 3 --burn-subtitles --prores --dry-run";
    expect(cmdText()).toBe(expectedCmd);
    expect(budgetText()).toContain("Chapter 3");
    expect(budgetText()).toContain("1,440 frames");
    expect(budgetText()).toContain("1920×1080");

    // Round-trip through the real CLI parser in cinema-render-plan.ts
    const argv = expectedCmd.split(" ").slice(2);
    const parsed = parseEpisodeRenderArgs(argv);
    expect(parsed.input).toBe("public/episodes/ep1.json");
    expect(parsed.preset).toBe("1080p");
    expect(parsed.fps).toBe(24);
    expect(parsed.chapter).toBe(3);
    expect(parsed.burnSubtitles).toBe(true);
    expect(parsed.prores).toBe(true);
    expect(parsed.dryRun).toBe(true);

    // Copy command invokes callback and updates label
    dom.root.querySelector('[data-testid="dcs-copy-command"]')?.click();
    await flushPreact();
    expect(onCopyCommand).toHaveBeenCalledTimes(1);
    expect(onCopyCommand).toHaveBeenCalledWith(expectedCmd);
    expect(dom.root.querySelector('[data-testid="dcs-copy-command"]')?.textContent).toBe("Copied command");
  });

  it("supports multi-episode switching (ep1/ep2/ep3), authored camera anchors, and Dawn legacy alias normalization", () => {
    // Dawn atmosphere helper normalizes all legacy aliases to "Synthwave Dawn"
    expect(formatDawnAtmosphereLabel("synthwave_dusk")).toBe("Synthwave Dawn");
    expect(formatDawnAtmosphereLabel("cyber_dusk")).toBe("Synthwave Dawn");
    expect(formatDawnAtmosphereLabel({ from: "golden_hour", to: "synthwave_dawn" })).toBe(
      "Golden harbor → Synthwave Dawn",
    );

    // Authored semantic camera anchor resolution
    expect(formatCameraAnchorLabel("harborMouth")).toBe("Harbor mouth");
    expect(formatCameraAnchorLabel("monument:town_hall")).toBe("Monument · town hall");
    const customChapter = {
      ...EP1.chapters[0]!,
      shots: [
        {
          id: "s1",
          durationSec: 10,
          day: 1,
          camera: { kind: "orbit" as const, target: "lighthouse" as const, distance: 120 },
        },
      ],
    };
    expect(resolveChapterCameraAnchor(customChapter)).toBe("lighthouse");

    // Multi-episode tabs (ep1, ep2, ep3)
    const ep2: EpisodeManifestV1 = { ...EP1, id: "ep2-city-that-slept", number: 2, title: "The City That Slept" };
    const ep3: EpisodeManifestV1 = { ...EP1, id: "ep3-machine-stops", number: 3, title: "When the Machine Stops" };
    const onSelectManifest = vi.fn();

    render(
      <DirectorCueStrip
        manifest={EP1}
        manifests={[EP1, ep2, ep3]}
        onSelectManifest={onSelectManifest}
        onJumpChapter={vi.fn()}
      />,
      dom.root as unknown as Element,
    );

    expect(dom.root.querySelectorAll(".dcs-ep-tab")).toHaveLength(3);
    dom.root.querySelector('[data-testid="dcs-tab-ep2"]')?.click();
    expect(onSelectManifest).toHaveBeenCalledWith(ep2);

    // Standalone command builder with --audio
    expect(
      buildEpisodeRenderCommand({
        manifestPath: "public/episodes/ep2.json",
        preset: "4k",
        fps: 60,
        vtt: true,
        audioPath: "renders/ep2-dawn.wav",
      }),
    ).toBe(
      "node scripts/render-episode-4k.mjs public/episodes/ep2.json --preset 4k --fps 60 --vtt --audio renders/ep2-dawn.wav",
    );
  });
});
