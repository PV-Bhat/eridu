import { render } from "preact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ep1Json from "../../../public/episodes/ep1.json";
import { parseShareLinkUrl } from "../share-link";
import type { EpisodeManifestV1 } from "./episode-manifest";
import {
  ACT2_HONESTY_BADGE_TEXT,
  buildStoryCardFilename,
  escapeXml,
  isAct2Moment,
  renderStoryCardSvg,
  resolveCaptionTokensToPlainText,
  resolveStoryCardShareUrl,
  storyCardFromEpisodeChapter,
  wrapSvgText,
  type StoryCardAspect,
  type StoryCardMomentInput,
  type StoryCardTheme,
} from "./story-cards-export";
import {
  buildMomentFromStudioShot,
  formatStudioAtmosphere,
  StudioScreen,
} from "../studio/studio-screen";
import type * as StoryCardsExportUi from "./story-cards-export.jsx";

const { StoryCardsExport } = await vi.importActual<typeof StoryCardsExportUi>("./story-cards-export.tsx");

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
  innerHTML = "";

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

describe("Studio StoryCardsExport deterministic SVG/PNG generator & UI (v12.3.0)", () => {
  let dom: ReturnType<typeof installFakeDom>;

  beforeEach(() => {
    dom = installFakeDom();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    dom.cleanup();
  });

  it("renders valid deterministic 16:9 and 1:1 SVG cards in Archival Parchment and Nocturnal Folio with Dawn palette hygiene", () => {
    const moment = storyCardFromEpisodeChapter(EP1, 1, { baseUrl: "https://openeridu.org/" });
    const combos: Array<[StoryCardAspect, StoryCardTheme, number, number, string]> = [
      ["16:9", "parchment", 1600, 900, "#f5efe3"],
      ["16:9", "nocturnal", 1600, 900, "#121826"],
      ["1:1", "parchment", 1080, 1080, "#f5efe3"],
      ["1:1", "nocturnal", 1080, 1080, "#121826"],
    ];

    for (const [aspect, theme, w, h, expectedBg] of combos) {
      const svg = renderStoryCardSvg(moment, { aspect, theme });
      expect(svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
      expect(svg).toContain(`width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"`);
      expect(svg).toContain(`fill="${expectedBg}"`);
      expect(svg).toContain('fill="#f08a45"'); // Dawn Orange horizon rule
      expect(svg).toContain("Newsreader");
      expect(svg).toContain("Inter");
      expect(svg).toContain("IBM Plex Mono");
      expect(svg).toContain("Open Eridu");
      expect(svg).toContain("Project ERiDU");
      expect(svg).toContain("astra-castle-n20-02");
      expect(svg).toContain("Moss · Day 2");
      expect(svg).toContain("I am switching to bread as Agent-1 suggested.");
      // Act I Day 1 must NOT show Act II honesty badge
      expect(svg).not.toContain('data-act2-honesty="true"');

      // Brand & Dawn hygiene: zero coral, zero dusk, zero OpenERiDU/OpenEridu, zero external font/CSS URLs
      expect(svg.toLowerCase()).not.toContain("#e8846b");
      expect(svg.toLowerCase()).not.toContain("dusk");
      expect(svg).not.toContain("OpenERiDU");
      expect(svg).not.toContain("OpenEridu");
      expect(svg).not.toContain("fonts.googleapis.com");
    }

    // Deterministic output for identical inputs
    expect(renderStoryCardSvg(moment, { aspect: "16:9", theme: "parchment" })).toBe(
      renderStoryCardSvg(moment, { aspect: "16:9", theme: "parchment" }),
    );
  });

  it("includes mandatory Act II Day 100 honesty badge, Day 100->400 multiple, and canonical share-link.ts URL when day > 100", () => {
    const ch6 = storyCardFromEpisodeChapter(EP1, 6, {
      baseUrl: "https://openeridu.org/",
      day100Score: 11_050_909,
      day400Score: 851_682_811,
    });

    expect(isAct2Moment(ch6)).toBe(true);
    expect(ch6.day).toBe(167);
    expect(ch6.act2Multiple).toBeCloseTo(77.1, 2);

    const svg = renderStoryCardSvg(ch6, { aspect: "16:9", theme: "nocturnal" });
    expect(svg).toContain('data-act2-honesty="true"');
    expect(svg).toContain(escapeXml(ACT2_HONESTY_BADGE_TEXT));
    expect(svg).toContain("77.10×");
    expect(svg).toContain("11,050,909");
    expect(svg).toContain("851,682,811");

    // Canonical share-link.ts URL embeds cleanly and round-trips through parseShareLinkUrl
    const shareUrl = resolveStoryCardShareUrl(ch6);
    expect(svg).toContain(`data-share-url="${escapeXml(shareUrl)}"`);
    const parsed = parseShareLinkUrl(shareUrl);
    expect(parsed.screen).toBe("explore");
    expect(parsed.run).toBe("astra-castle-n20-02");
    expect(parsed.day).toBe(167);
    expect(parsed.era).toBe("act2");
    expect(parsed.lens).toBe("score");
    expect(parsed.ep).toBe(1);
    expect(parsed.ch).toBe(6);

    // Deterministic filename helper
    expect(buildStoryCardFilename(ch6, { aspect: "1:1", theme: "nocturnal" }, "png")).toBe(
      "eridu-astra-castle-n20-02-d167-ch6-1x1-nocturnal.png",
    );
  });

  it("resolves {Agent-14} caption tokens, wraps long quotes cleanly, and escapes XML special characters", () => {
    expect(resolveCaptionTokensToPlainText("Day 43. {Agent-14} delivers 29 timber.")).toBe(
      "Day 43. Copper delivers 29 timber.",
    );

    const wrapped = wrapSvgText(
      "Twenty agents wake on an empty shore, write 511 rules, and leave behind a compounding city.",
      34,
      2,
    );
    expect(wrapped).toHaveLength(2);
    expect(wrapped[0]!.length).toBeLessThanOrEqual(34);
    expect(wrapped[1]!.length).toBeLessThanOrEqual(34);

    const specialMoment: StoryCardMomentInput = {
      title: 'Quote <script> & "test"',
      runId: "astra-castle-n3-02",
      day: 120,
      act2Multiple: 189.33,
      quote: { text: "A & B < C > D", displayName: "Cobalt", colorHex: "#2563eb", day: 54 },
    };
    const svg = renderStoryCardSvg(specialMoment, { aspect: "1:1", theme: "parchment" });
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;script&gt;");
    expect(svg).toContain("A &amp; B &lt; C &gt; D");
    expect(svg).toContain("189.3×");
  });

  it("renders StoryCardsExport UI with single Dawn Orange CTA, aspect/theme/chapter toggles, and export callbacks", async () => {
    const onExportPng = vi.fn();
    const onExportSvg = vi.fn();
    const onCopyShareUrl = vi.fn();
    const onClose = vi.fn();

    render(
      <StoryCardsExport
        manifest={EP1}
        initialChapterIndex={1}
        baseUrl="https://openeridu.org/"
        onExportPng={onExportPng}
        onExportSvg={onExportSvg}
        onCopyShareUrl={onCopyShareUrl}
        onClose={onClose}
      />,
      dom.root as unknown as Element,
    );

    // Strictly ONE Dawn Orange primary CTA on the entire panel
    const featured = dom.root.querySelectorAll('[data-featured-cta="true"]');
    expect(featured).toHaveLength(1);
    expect(featured[0]!.getAttribute("data-testid")).toBe("sce-export-png");

    // Initially Ch 1 (Act I): no Act II honesty banner, 1600x900 parchment
    expect(dom.root.querySelector('[data-testid="sce-act2-honesty"]')).toBeNull();
    expect(dom.root.querySelector('[data-testid="sce-dimensions"]')?.textContent).toContain("1600×900");

    // Switch to 1:1 Square + Nocturnal Folio + Chapter 6 (Act II Day 167)
    dom.root.querySelector('[data-testid="sce-aspect-1x1"]')?.click();
    dom.root.querySelector('[data-testid="sce-theme-nocturnal"]')?.click();
    dom.root.querySelector('[data-testid="sce-chapter-6"]')?.click();
    await flushPreact();

    expect(dom.root.querySelector('[data-testid="sce-dimensions"]')?.textContent).toContain("1080×1080");
    expect(dom.root.querySelector('[data-testid="sce-dimensions"]')?.textContent).toContain("Day 167");
    expect(dom.root.querySelector('[data-testid="sce-act2-honesty"]')?.textContent).toBe(ACT2_HONESTY_BADGE_TEXT);

    const preview = dom.root.querySelector('[data-testid="sce-preview-frame"]');
    expect(preview?.getAttribute("data-aspect")).toBe("1:1");
    expect(preview?.getAttribute("data-theme")).toBe("nocturnal");
    expect(preview?.innerHTML).toContain('width="1080" height="1080"');
    expect(preview?.innerHTML).toContain('fill="#121826"');
    expect(preview?.innerHTML).toContain('data-act2-honesty="true"');

    // Trigger SVG export, PNG export (Node fallback invokes onExportPng), Copy link, and Close
    dom.root.querySelector('[data-testid="sce-export-svg"]')?.click();
    expect(onExportSvg).toHaveBeenCalledTimes(1);
    expect(onExportSvg.mock.calls[0]![0]).toMatchObject({
      aspect: "1:1",
      theme: "nocturnal",
      filename: "eridu-astra-castle-n20-02-d167-ch6-1x1-nocturnal.svg",
    });

    dom.root.querySelector('[data-testid="sce-export-png"]')?.click();
    await flushPreact();
    expect(onExportPng).toHaveBeenCalledTimes(1);
    expect(onExportPng.mock.calls[0]![0]).toMatchObject({
      aspect: "1:1",
      theme: "nocturnal",
      filename: "eridu-astra-castle-n20-02-d167-ch6-1x1-nocturnal.png",
    });

    dom.root.querySelector('[data-testid="sce-copy-url"]')?.click();
    await flushPreact();
    expect(onCopyShareUrl).toHaveBeenCalledTimes(1);
    expect(onCopyShareUrl.mock.calls[0]![0]).toContain("era=act2");
    expect(onCopyShareUrl.mock.calls[0]![0]).toContain("day=167");

    dom.root.querySelector('[data-testid="sce-close"]')?.click();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("inherits live Studio shotMoment by default with source toggle to Episode chapters and single CTA", async () => {
    const liveShotMoment: StoryCardMomentInput = {
      title: "Cobalt · Day 64",
      subtitle: "Golden Harbor · Act I",
      runId: "astra63-contrib-solo-01-a",
      day: 64,
      era: "act1",
      lens: "policies",
      followSeat: "Agent-1",
      sky: "golden_harbor",
    };

    render(
      <StoryCardsExport
        manifest={EP1}
        shotMoment={liveShotMoment}
        baseUrl="https://openeridu.org/"
      />,
      dom.root as unknown as Element,
    );

    // Defaults to inherited Live shot rather than EP1 Chapter 1
    expect(dom.root.querySelector('[data-testid="sce-dimensions"]')?.textContent).toContain("astra63-contrib-solo-01-a");
    expect(dom.root.querySelector('[data-testid="sce-dimensions"]')?.textContent).toContain("Day 64");
    expect(dom.root.querySelector('[data-testid="sce-chapter-strip"]')).toBeNull();
    expect(dom.root.querySelector('[data-testid="sce-share-url"]')?.textContent).toContain("run=astra63-contrib-solo-01-a");
    expect(dom.root.querySelector('[data-testid="sce-share-url"]')?.textContent).toContain("lens=policies");

    // Toggle to Episode mode exposes chapter strip cleanly
    dom.root.querySelector('[data-testid="sce-source-episode"]')?.click();
    await flushPreact();
    expect(dom.root.querySelector('[data-testid="sce-chapter-strip"]')).not.toBeNull();
    expect(dom.root.querySelector('[data-testid="sce-dimensions"]')?.textContent).toContain("astra-castle-n20-02");

    // Toggle back to Live shot
    dom.root.querySelector('[data-testid="sce-source-shot"]')?.click();
    await flushPreact();
    expect(dom.root.querySelector('[data-testid="sce-dimensions"]')?.textContent).toContain("astra63-contrib-solo-01-a");

    // Strictly ONE Dawn Orange CTA remains visible
    expect(dom.root.querySelectorAll('[data-featured-cta="true"]')).toHaveLength(1);
  });

  it("renders Studio active-shot pill across sub-tabs, Return to Explore button, and inherited shot telemetry", async () => {
    const onReturnToExplore = vi.fn();
    const onClose = vi.fn();
    const noop = () => {};

    const shot = {
      runId: "astra-castle-n20-02",
      cityLabel: "astra-castle-n20-02",
      day: 142,
      era: "Act II",
      activeLens: "policies",
      atmosphere: "synthwave_dawn",
      cameraPreset: "street_promenade",
      cameraYawDeg: -28,
      cameraPitchDeg: 5,
      cameraDistance: 32,
      selectedAgent: "Agent-14",
      selectedAgentLabel: "Copper",
    };

    render(
      <StudioScreen
        onOpenDirector={noop}
        onOpenBlueprint={noop}
        onOpenCityCraft={noop}
        onOpenPhotoMode={noop}
        onOpenNewRun={noop}
        onReturnToExplore={onReturnToExplore}
        onClose={onClose}
        shot={shot}
        episodeManifests={[EP1]}
      />,
      dom.root as unknown as Element,
    );

    // Single plain shot line in header (raw run id behind Details)
    const pill = dom.root.querySelector('[data-testid="studio-active-shot-pill"]');
    expect(pill).not.toBeNull();
    expect(pill?.textContent).toContain("GPT-6.2 Astra");
    expect(pill?.textContent).toContain("day 142");
    expect(pill?.textContent).toContain("Policies lens");
    expect(formatStudioAtmosphere("synthwave_dusk")).toBe("Synthwave Dawn");
    expect(formatStudioAtmosphere("dawn_rise")).toBe("Dawn rise");
    expect(formatStudioAtmosphere("golden_harbor")).toBe("Golden harbor");

    // 5 clean Studio tabs (Shot | Blueprints | Moment cards | Episodes | Audio) and zero duplicate Director tile
    expect(dom.root.querySelectorAll('[role="tab"]')).toHaveLength(5);
    expect(dom.root.querySelector('[data-studio-tool="director"]')).toBeNull();

    // Return to Explore button calls explicit handler (single exit)
    const returnBtn = dom.root.querySelector('[data-testid="studio-return-explore"]');
    expect(returnBtn).not.toBeNull();
    expect(returnBtn?.textContent).toContain("Explore");
    expect(returnBtn?.getAttribute("aria-label")).toBe("Return to Explore");
    returnBtn?.click();
    expect(onReturnToExplore).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    // Inherited moment builder produces accurate Act II Moment Card input
    const moment = buildMomentFromStudioShot(shot);
    expect(moment).not.toBeNull();
    expect(moment?.runId).toBe("astra-castle-n20-02");
    expect(moment?.day).toBe(142);
    expect(moment?.era).toBe("act2");
    expect(moment?.lens).toBe("policies");
    expect(moment?.followSeat).toBe("Agent-14");
    expect(moment?.sky).toBe("synthwave_dawn");

    // Live frame embeds <image> in Moment Card SVG when provided
    const fakeFrame = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const framedSvg = renderStoryCardSvg({ ...moment!, frameImageDataUrl: fakeFrame }, { aspect: "1:1", theme: "parchment" });
    expect(framedSvg).toContain("<image");
    expect(framedSvg).toContain('data-live-frame="true"');

    // Switching to Episodes keeps the single shot line in the header
    dom.root.querySelector('[data-studio-tab="episodes"]')?.click();
    await flushPreact();
    expect(dom.root.querySelector('[data-testid="studio-active-shot-pill"]')).not.toBeNull();

    // Switching to Audio keeps the single shot line in the header
    dom.root.querySelector('[data-studio-tab="audio"]')?.click();
    await flushPreact();
    expect(dom.root.querySelector('[data-testid="studio-active-shot-pill"]')).not.toBeNull();
  });

  it("enforces responsive width-containment CSS rules to eliminate 1366x768 horizontal overflow", async () => {
    const fsSpec = "node:fs";
    const fsMod = (await import(/* @vite-ignore */ fsSpec)) as {
      readFileSync: (path: URL, encoding: "utf8") => string;
    };
    const sceCss = fsMod.readFileSync(new URL("./story-cards-export.css", import.meta.url), "utf8");
    const stCss = fsMod.readFileSync(new URL("../studio/studio-screen.css", import.meta.url), "utf8");

    // Moment card panel never forces fixed 880px wider than parent container
    expect(sceCss).toContain("width: 100%;");
    expect(sceCss).toContain("max-width: min(880px, calc(100vw - 32px));");
    expect(sceCss).toContain("aspect-ratio: 16 / 9;");
    expect(sceCss).toContain("aspect-ratio: 1 / 1;");
    expect(sceCss).toContain("min-width: 0;");
    expect(sceCss).not.toMatch(/min-width:\s*220px/);
    expect(sceCss.toLowerCase()).not.toContain("#e8846b");
    expect(sceCss.toLowerCase()).not.toContain("dusk");

    // Studio wide subpanel constrains embedded Moment Card & Director Cue panels to 100% width
    expect(stCss).toContain(".st-subpanel .sce-panel");
    expect(stCss).toContain("max-width: 100%;");
    expect(stCss).toContain("min-height: 44px;");
    expect(stCss.toLowerCase()).not.toContain("#e8846b");
    expect(stCss.toLowerCase()).not.toContain("dusk");
  });
});
