import { render } from "preact";
import { describe, expect, it } from "vitest";
import {
  deriveCityThumbSpec,
  RunCityThumb,
  type CityThumbMeta,
} from "./run-city-thumb";

async function readLocalText(relPath: string): Promise<string> {
  const fsId = "node:fs";
  const fs = (await import(/* @vite-ignore */ fsId)) as {
    readFileSync(url: URL, enc: string): string;
  };
  return fs.readFileSync(new URL(relPath, import.meta.url), "utf8");
}

// ---------------------------------------------------------------------------
// Minimal in-memory DOM shim for Preact 11 SVG rendering in Node Vitest
// ---------------------------------------------------------------------------

class FakeNode {
  nodeType: number;
  parentNode: FakeNode | null = null;
  childNodes: FakeNode[] = [];
  constructor(nodeType: number) {
    this.nodeType = nodeType;
  }
  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }
  get nextSibling(): FakeNode | null {
    if (!this.parentNode) return null;
    const i = this.parentNode.childNodes.indexOf(this);
    return i >= 0 ? this.parentNode.childNodes[i + 1] ?? null : null;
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
    if (idx >= 0) this.childNodes.splice(idx, 1);
    child.parentNode = null;
    return child;
  }
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }
}

class FakeText extends FakeNode {
  data: string;
  constructor(text: string) {
    super(3);
    this.data = text;
  }
}

class FakeElement extends FakeNode {
  tagName: string;
  attributes = new Map<string, string>();
  style: Record<string, string> = {};
  constructor(tag: string) {
    super(1);
    this.tagName = tag;
  }
  setAttribute(name: string, value: string) {
    this.attributes.set(name, String(value));
  }
  setAttributeNS(_ns: string | null, name: string, value: string) {
    this.attributes.set(name, String(value));
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  removeAttribute(name: string) {
    this.attributes.delete(name);
  }
  addEventListener() {}
  removeEventListener() {}
  serialize(): string {
    const attrs = Array.from(this.attributes.entries())
      .map(([k, v]) => ` ${k}="${v}"`)
      .join("");
    const inner = this.childNodes
      .map((c) => (c instanceof FakeText ? c.data : c instanceof FakeElement ? c.serialize() : ""))
      .join("");
    return `<${this.tagName}${attrs}>${inner}</${this.tagName}>`;
  }
}

function renderToMarkup(vnode: preact.ComponentChild): string {
  const prevDoc = (globalThis as { document?: unknown }).document;
  const doc = {
    createElement: (tag: string) => new FakeElement(tag),
    createElementNS: (_ns: string, tag: string) => new FakeElement(tag),
    createTextNode: (txt: string) => new FakeText(txt),
    createComment: () => new FakeText(""),
  };
  (globalThis as { document?: unknown }).document = doc;
  try {
    const root = new FakeElement("div");
    render(vnode, root as unknown as Element);
    const out = root.childNodes
      .map((c) => (c instanceof FakeElement ? c.serialize() : c instanceof FakeText ? c.data : ""))
      .join("");
    render(null, root as unknown as Element);
    return out;
  } finally {
    if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
    else (globalThis as { document?: unknown }).document = prevDoc;
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("deriveCityThumbSpec — architectural footprint & prosperity tiers", () => {
  it("clearly distinguishes Solo (N=1), Town (N=3), and Metropolis (N=20)", () => {
    const solo = deriveCityThumbSpec({
      runId: "opus-solo-n1-01",
      agentCount: 1,
      finalScore: 85_000,
      days: 100,
    });
    const town = deriveCityThumbSpec({
      runId: "opus-town-n3-01",
      agentCount: 3,
      finalScore: 420_000,
      days: 100,
    });
    const metro = deriveCityThumbSpec({
      runId: "astra-castle-n20-02",
      agentCount: 20,
      finalScore: 9_800_000,
      days: 100,
    });

    expect(solo.footprintClass).toBe("solo");
    expect(solo.bankLayout).toBe("single_west");
    expect(solo.hasGrandCanal).toBe(false);
    expect(solo.hasSeawallMoles).toBe(false);
    expect(solo.districtCount).toBe(1);
    expect(solo.buildingCount).toBeLessThanOrEqual(5);
    expect(solo.buildings.every((b) => b.bank === "west")).toBe(true);

    expect(town.footprintClass).toBe("town");
    expect(town.bankLayout).toBe("harbor_cluster");
    expect(town.hasGrandCanal).toBe(false);
    expect(town.hasSeawallMoles).toBe(true);
    expect(town.buildingCount).toBeGreaterThan(solo.buildingCount);
    expect(town.buildingCount).toBeLessThan(metro.buildingCount);

    expect(metro.footprintClass).toBe("metropolis");
    expect(metro.bankLayout).toBe("dual_bank_canal");
    expect(metro.hasGrandCanal).toBe(true);
    expect(metro.hasSeawallMoles).toBe(true);
    expect(metro.hasPharosBeacon).toBe(true);
    expect(metro.hasAqueduct).toBe(true);
    expect(metro.districtCount).toBeGreaterThanOrEqual(5);
    expect(metro.buildings.some((b) => b.bank === "west")).toBe(true);
    expect(metro.buildings.some((b) => b.bank === "east")).toBe(true);
    expect(metro.waterfrontDensity).toBeGreaterThan(town.waterfrontDensity);
    expect(town.waterfrontDensity).toBeGreaterThan(solo.waterfrontDensity);
  });

  it("upgrades road style, aqueduct, and Capitolium dome monotonically across prosperity tiers 0..4", () => {
    const scores = [4_200, 45_000, 450_000, 2_500_000, 12_000_000];
    const specs = scores.map((finalScore, idx) =>
      deriveCityThumbSpec({
        runId: `tier-test-${idx}`,
        agentCount: 16,
        finalScore,
        days: 100,
      }),
    );

    expect(specs.map((s) => s.prosperityTier)).toEqual([0, 1, 2, 3, 4]);
    expect(specs[0]!.roadStyle).toBe("dirt_tracks");
    expect(specs[1]!.roadStyle).toBe("dirt_tracks");
    expect(specs[2]!.roadStyle).toBe("travertine_via");
    expect(specs[3]!.roadStyle).toBe("travertine_via");
    expect(specs[4]!.roadStyle).toBe("travertine_via");

    expect(specs[0]!.hasAqueduct).toBe(false);
    expect(specs[1]!.hasAqueduct).toBe(false);
    expect(specs[2]!.hasAqueduct).toBe(true);

    expect(specs[0]!.capitoliumTier).toBe("podium");
    expect(specs[2]!.capitoliumTier).toBe("portico");
    expect(specs[3]!.capitoliumTier).toBe("portico");
    expect(specs[4]!.capitoliumTier).toBe("dome");

    // Early low-day run remains humble even with moderate score
    const earlySmoke = deriveCityThumbSpec({
      runId: "smoke-d5",
      agentCount: 1,
      finalScore: 14_000,
      days: 5,
    });
    expect(earlySmoke.prosperityTier).toBe(0);
    expect(earlySmoke.roadStyle).toBe("dirt_tracks");
    expect(earlySmoke.capitoliumTier).toBe("none");

    // Classic showcase always gets metropolis + dome tier 4
    const showcase = deriveCityThumbSpec({
      runId: "synthetic:max-city",
      isShowcase: true,
      finalScore: 1,
      days: 100,
    });
    expect(showcase.footprintClass).toBe("metropolis");
    expect(showcase.prosperityTier).toBe(4);
    expect(showcase.capitoliumTier).toBe("dome");
    expect(showcase.hasGrandCanal).toBe(true);
  });

  it("derives honest Act II curve and multiple when present and omits when absent/invalid", () => {
    const withAct2 = deriveCityThumbSpec({
      runId: "astra-castle-n20-02",
      agentCount: 20,
      finalScore: 1_000_000,
      days: 100,
      afterlife: {
        hasContinuation: true,
        score: 14_500_000,
        lastDay: 400,
        isValid: true,
        stalled: false,
      },
    });
    expect(withAct2.act2HasContinuation).toBe(true);
    expect(withAct2.act2Stalled).toBe(false);
    expect(withAct2.act2Multiple).toBeCloseTo(14.5, 4);
    expect(withAct2.act2CurvePath).toMatch(/^M[\d.]+,[\d.]+\s+Q/);
    expect(withAct2.act2Act1Path).toMatch(/^M[\d.]+,[\d.]+\s+Q/);
    expect(withAct2.act2EndPoint).not.toBeNull();

    const stalled = deriveCityThumbSpec({
      runId: "stall-run-n20",
      agentCount: 20,
      finalScore: 800_000,
      days: 100,
      afterlife: {
        hasContinuation: true,
        score: 820_000,
        lastDay: 163,
        isValid: true,
        stalled: true,
      },
    });
    expect(stalled.act2HasContinuation).toBe(true);
    expect(stalled.act2Stalled).toBe(true);
    expect(stalled.act2CurvePath).toMatch(/^M[\d.]+,[\d.]+\s+L.*\s+L/);

    const absent = deriveCityThumbSpec({
      runId: "no-act2-run",
      agentCount: 6,
      finalScore: 500_000,
      days: 100,
      afterlife: null,
    });
    expect(absent.act2HasContinuation).toBe(false);
    expect(absent.act2CurvePath).toBeNull();
    expect(absent.act2Multiple).toBeNull();

    const invalid = deriveCityThumbSpec({
      runId: "bad-act2-run",
      agentCount: 6,
      finalScore: 500_000,
      days: 100,
      afterlife: {
        hasContinuation: true,
        score: 9_000_000,
        lastDay: 400,
        isValid: false,
      },
    });
    expect(invalid.act2HasContinuation).toBe(false);
    expect(invalid.act2CurvePath).toBeNull();
  });

  it("is 100% deterministic for identical runId and varies silhouettes across different runIds", () => {
    const meta: CityThumbMeta = {
      runId: "determinism-seed-42",
      agentCount: 20,
      finalScore: 3_200_000,
      days: 100,
      promptFraming: "prompt",
    };
    const a = deriveCityThumbSpec(meta);
    const b = deriveCityThumbSpec(meta);
    const c = deriveCityThumbSpec({ ...meta, runId: "determinism-seed-99" });

    expect(a).toEqual(b);
    expect(a.seed).not.toBe(c.seed);
    expect(a.buildings).not.toEqual(c.buildings);
    expect(a.isCoopFraming).toBe(true);
  });
});

describe("<RunCityThumb /> SVG rendering", () => {
  it("renders distinct inline SVG architecture for Solo vs Metropolis and Act II vs Act I only", () => {
    const soloMarkup = renderToMarkup(
      <RunCityThumb
        meta={{
          runId: "solo-render-01",
          agentCount: 1,
          finalScore: 5_000,
          days: 100,
        }}
      />,
    );
    expect(soloMarkup).toContain('data-footprint="solo"');
    expect(soloMarkup).toContain('data-bank="single_west"');
    expect(soloMarkup).toContain('data-grand-canal="false"');
    expect(soloMarkup).toContain('data-has-act2="false"');
    expect(soloMarkup).not.toContain('data-act2-curve="true"');
    expect(soloMarkup).not.toContain('data-aqueduct="true"');
    expect(soloMarkup).toContain("Solo");
    expect(soloMarkup).toContain("N=1");
    expect(soloMarkup).toContain("Act I only");

    const metroMarkup = renderToMarkup(
      <RunCityThumb
        meta={{
          runId: "metro-render-20",
          agentCount: 20,
          finalScore: 11_000_000,
          days: 100,
          afterlife: {
            hasContinuation: true,
            score: 165_000_000,
            lastDay: 400,
            isValid: true,
          },
        }}
      />,
    );
    expect(metroMarkup).toContain('data-footprint="metropolis"');
    expect(metroMarkup).toContain('data-bank="dual_bank_canal"');
    expect(metroMarkup).toContain('data-grand-canal="true"');
    expect(metroMarkup).toContain('data-aqueduct="true"');
    expect(metroMarkup).toContain('data-pharos="true"');
    expect(metroMarkup).toContain('data-capitolium="dome"');
    expect(metroMarkup).toContain('data-act2-curve="true"');
    expect(metroMarkup).toContain("Metropolis");
    expect(metroMarkup).toContain("N=20");
    expect(metroMarkup).toContain("Act II · 15×");

    const stalledMarkup = renderToMarkup(
      <RunCityThumb
        meta={{
          runId: "stalled-render-20",
          agentCount: 20,
          finalScore: 900_000,
          days: 100,
          afterlife: {
            hasContinuation: true,
            score: 910_000,
            lastDay: 163,
            isValid: true,
            stalled: true,
          },
        }}
      />,
    );
    expect(stalledMarkup).toContain("Stalled D163");
    expect(stalledMarkup).toContain('data-act2-curve="true"');

    const compactMarkup = renderToMarkup(
      <RunCityThumb
        variant="compact"
        meta={{
          runId: "metro-compact-20",
          agentCount: 20,
          finalScore: 11_000_000,
          days: 100,
          afterlife: { hasContinuation: true, score: 50_000_000, lastDay: 400, isValid: true },
        }}
      />,
    );
    expect(compactMarkup).not.toContain("rct-overlay-meta");
    expect(compactMarkup).not.toContain('data-act2-curve="true"');
    expect(compactMarkup).toContain('aria-hidden="true"');

    const labeledMarkup = renderToMarkup(
      <RunCityThumb
        ariaLabel="Coastal metropolis silhouette"
        meta={{ runId: "labeled-01", agentCount: 12, finalScore: 2_000_000 }}
      />,
    );
    expect(labeledMarkup).toContain('role="img"');
    expect(labeledMarkup).toContain('aria-label="Coastal metropolis silhouette"');
  });
});

describe("Wave 3 RunCityThumb brand, CSS & zero-network hygiene", () => {
  it("enforces zero forbidden tokens, zero uppercase, <=6px radius, and zero network fetches", async () => {
    const thumbTsx = await readLocalText("./run-city-thumb.tsx");
    const modalTsx = await readLocalText("./run-selector-modal.tsx");
    const modalCss = await readLocalText("./run-selector-modal.css");

    // Extract our newly added .rct-* stylesheet block cleanly
    const rctMarker = modalCss.indexOf("/* ====\n * RunCityThumb");
    const rctStart = rctMarker >= 0 ? rctMarker : modalCss.indexOf(".rct-thumb {");
    expect(rctStart).toBeGreaterThan(-1);
    const rctCss = modalCss.slice(rctStart);

    const forbiddenRe = /#e8846b\b|rgb\(\s*232\s*,\s*132\s*,\s*107\s*\)|\bdusk\b|\bOpenERiDU\b|\bOpenEridu\b/i;
    expect(forbiddenRe.test(thumbTsx)).toBe(false);
    expect(forbiddenRe.test(rctCss)).toBe(false);

    // Zero network fetches / external asset URLs
    expect(/\bfetch\s*\(|XMLHttpRequest|https?:\/\//i.test(thumbTsx)).toBe(false);

    // Strict DESIGN.md checks on new CSS rules: zero text-transform: uppercase, max 6px border-radius
    expect(/text-transform\s*:\s*uppercase/i.test(rctCss)).toBe(false);
    const radiusMatches = Array.from(rctCss.matchAll(/border-radius\s*:\s*(\d+(?:\.\d+)?)px/gi));
    for (const m of radiusMatches) {
      expect(Number(m[1])).toBeLessThanOrEqual(6);
    }

    // Also verify run-selector-modal.tsx wires RunCityThumb across cards, list rows, panorama, and compare
    expect(modalTsx).toContain('import { RunCityThumb, type CityThumbMeta } from "./run-city-thumb";');
    const usageCount = (modalTsx.match(/<RunCityThumb\b/g) ?? []).length;
    expect(usageCount).toBeGreaterThanOrEqual(4);
  });
});
