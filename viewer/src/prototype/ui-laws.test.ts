/**
 * Open Eridu — Sprint 8 UI Law Gates (`src/prototype/ui-laws.test.ts`)
 * Authoritative specification: docs/SPRINT8_FABLE_UI_MASTER_PLAN.md (Part I & Part IV)
 *
 * Eight structural & visual-integrity gates enforced via Vitest (reading real disk files
 * via Node built-ins so Vitest's `css: false` stub never turns CSS imports into empty strings):
 *   Gate 1 — `index.tsx` line ceiling (<= 14,500 hard cap; <= 12,800 post-Phase 0)
 *   Gate 2 — No `MannequinAvatarSvg` or `avatar-mannequin` in `src` (expanded when Track A finishes)
 *   Gate 3 — Zero hex or `rgba()` literals in the clean CSS file list (non-empty check enforced)
 *   Gate 4 — Zero `text-transform: uppercase` and zero `border-radius > 6px` in the clean CSS list
 *   Gate 5 — Live WCAG 2.1 contrast >= 4.5:1 for all semantic token pairs in `ui/tokens.css` (both themes)
 *   Gate 6 — `shipmentRecord()` record truth & NO literal quotation marks on walker commentary (Track B)
 *   Gate 7 — Single definitions (one wonder table, one governor-state rule, one goods order, 10 painted WebPs)
 *   Gate 8 — Critical CSS tokens in `index.html` match `ui/tokens.css` (flipped on by Track D)
 */

import { describe, expect, it } from "vitest";
import { GOOD_ORDER, goodIconUrl } from "./assets/icons";
import {
  formatGovernorStateSummary,
  formatPolicyThroughput,
  partyName,
  plural,
  resolveGovernorState,
  summarizeGovernorStates,
} from "./ui/kit";
import {
  ORDER_OF_MAGNITUDE_WONDERS,
  WONDERS,
  highestUnlockedWonderKey,
  resolveUnlockedWonders,
} from "./ui/achievements/milestones";
import { resolveRecordedCastleLevel } from "./ui/monument-provenance";

/* ── Minimal typed Node built-in loader (no @types/node needed under strict DOM tsconfig) ── */
interface NodeDirent {
  name: string;
  isDirectory(): boolean;
}
interface NodeFs {
  readFileSync(p: string, enc: "utf8"): string;
  existsSync(p: string): boolean;
  readdirSync(p: string, opts: { withFileTypes: true }): NodeDirent[];
}
interface NodePath {
  resolve(...parts: string[]): string;
  join(...parts: string[]): string;
  dirname(p: string): string;
  relative(from: string, to: string): string;
}
interface NodeUrl {
  fileURLToPath(u: string): string;
}
const getBuiltin = (
  globalThis as unknown as { process: { getBuiltinModule: (id: string) => unknown } }
).process.getBuiltinModule;
const fs = getBuiltin("node:fs") as NodeFs;
const path = getBuiltin("node:path") as NodePath;
const urlMod = getBuiltin("node:url") as NodeUrl;

const PROTO_ROOT = path.dirname(urlMod.fileURLToPath(import.meta.url));
const SRC_ROOT = path.resolve(PROTO_ROOT, "..");
const VIEWER_ROOT = path.resolve(SRC_ROOT, "..");

/**
 * Per-track Sprint 8 completion toggles.
 * Each track flips its own flag to `true` when landing its deliverables so Phase 0 exits 100% green
 * while final acceptance enforces all 8 gates across every file.
 */
const SPRINT8_TRACK_GATES = {
  /** Track A: deletes `avatar-mannequin.tsx`, cleans `civilization-hub.css`, deletes `ui/seat-directory.*`. */
  TRACK_A_DONE: true,
  /** Track B: deletes `ui/living-quote-popover.tsx`, cleans `ui/shipment/shipment.css`, adds `shipmentRecord()`. */
  TRACK_B_DONE: true,
  /** Track C: cleans `ui/economy/economy.css`, `ui/monument-provenance.css`, and `ui/achievements/achievements.css`. */
  TRACK_C_DONE: true,
  /** Track D: cleans `blueprint-studio.css` and `platform/platform.css`, syncs `index.html` critical CSS tokens. */
  TRACK_D_DONE: true,
} as const;

/** CSS files enforced at 0 hex, 0 rgba(), 0 uppercase, and <= 6px radius (Gates 3 & 4). */
const CLEAN_CSS_FILES: string[] = [
  "cards/cards.css",
  "cyber-sumer-theme.css",
  "display-settings.css",
  "observability/observability-lens-panel.css",
  "pace-plate.css",
  "research/diff/seed-variance-view.css",
  "research/economy-ledger/economy-ledger-view.css",
  "research/model-eval-drawer.css",
  "research/network-lens/network-divergence-view.css",
  "research/regime-explorer.css",
  "research/research-screen.css",
  "studio/studio-screen.css",
  "ui/chronicle-feed.css",
  "ui/expanding-dock.css",
  "ui/inspector/inspector-frame.css",
  "ui/kit/kit.css",
  "ui/stage-flow-toggles.css",
  ...(SPRINT8_TRACK_GATES.TRACK_A_DONE ? ["civilization-hub.css"] : []),
  ...(SPRINT8_TRACK_GATES.TRACK_B_DONE ? ["ui/shipment/shipment.css"] : []),
  ...(SPRINT8_TRACK_GATES.TRACK_C_DONE
    ? [
        "city-study.css",
        "ui/economy/economy.css",
        "ui/monument-provenance.css",
        "ui/achievements/achievements.css",
      ]
    : []),
  ...(SPRINT8_TRACK_GATES.TRACK_D_DONE
    ? ["blueprint-studio.css", "platform/platform.css"]
    : []),
];

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function walkFiles(dir: string, exts: readonly string[], out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, exts, out);
    else if (exts.some((ext) => entry.name.endsWith(ext))) out.push(full);
  }
  return out;
}

/* ── WCAG 2.1 contrast math for Gate 5 ───────────────────────────────────── */

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length === 3) {
    return [
      Number.parseInt(clean[0]! + clean[0]!, 16),
      Number.parseInt(clean[1]! + clean[1]!, 16),
      Number.parseInt(clean[2]! + clean[2]!, 16),
    ];
  }
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function mixRgb(
  c1: [number, number, number],
  w1: number,
  c2: [number, number, number],
): [number, number, number] {
  const w2 = 1 - w1;
  return [
    Math.round(c1[0] * w1 + c2[0] * w2),
    Math.round(c1[1] * w1 + c2[1] * w2),
    Math.round(c1[2] * w1 + c2[2] * w2),
  ];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const chan = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * chan(r) + 0.7152 * chan(g) + 0.0722 * chan(b);
}

function contrastRatio(a: [number, number, number], b: [number, number, number]): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function extractCssVarBlock(css: string, selectorMatch: RegExp): Record<string, string> {
  const stripped = stripCssComments(css);
  const vars: Record<string, string> = {};
  const blockRe = /([^{}]+)\{([^{}]+)\}/g;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(stripped)) !== null) {
    if (!selectorMatch.test(m[1]!)) continue;
    const declRe = /(--[a-z0-9-]+)\s*:\s*([^;]+);/gi;
    let d: RegExpExecArray | null;
    while ((d = declRe.exec(m[2]!)) !== null) {
      vars[d[1]!.trim()] = d[2]!.trim();
    }
  }
  return vars;
}

describe("Sprint 8 UI Law Gates", () => {
  it("Gate 1: prototype/index.tsx stays under the 14,500 hard cap (and <= 12,800 post-Phase 0)", () => {
    const lines = fs.readFileSync(path.join(PROTO_ROOT, "index.tsx"), "utf8").split(/\r?\n/).length;
    expect(lines).toBeLessThanOrEqual(14_500);
    expect(lines).toBeLessThanOrEqual(12_800);
  });

  it("Gate 2: blueprint-studio & index have zero avatar-mannequin imports (full src sweep when Track A finishes)", () => {
    const indexSrc = fs.readFileSync(path.join(PROTO_ROOT, "index.tsx"), "utf8");
    const blueprintSrc = fs.readFileSync(path.join(PROTO_ROOT, "blueprint-studio.tsx"), "utf8");
    expect(indexSrc).not.toMatch(/avatar-mannequin|MannequinHeadshot|MannequinAvatarSvg/);
    expect(blueprintSrc).not.toMatch(/avatar-mannequin|MannequinAvatarSvg/);

    if (SPRINT8_TRACK_GATES.TRACK_A_DONE) {
      const files = walkFiles(SRC_ROOT, [".ts", ".tsx"]).filter((f) => !f.endsWith("ui-laws.test.ts"));
      const offenders: string[] = [];
      for (const f of files) {
        const txt = fs.readFileSync(f, "utf8");
        if (/\bMannequinAvatarSvg\b|avatar-mannequin/.test(txt)) {
          offenders.push(path.relative(SRC_ROOT, f));
        }
      }
      expect(offenders).toEqual([]);
    }
  });

  it("Gate 3: zero hex or rgba() color literals in the clean CSS file list", () => {
    const violations: string[] = [];
    for (const rel of CLEAN_CSS_FILES) {
      const full = path.join(PROTO_ROOT, rel);
      const raw = fs.readFileSync(full, "utf8");
      expect(raw.length, `expected non-empty CSS file ${rel}`).toBeGreaterThan(20);
      const css = stripCssComments(raw);
      const hexes = css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [];
      const rgbas = css.match(/rgba?\(/gi) ?? [];
      if (hexes.length > 0 || rgbas.length > 0) {
        violations.push(`${rel}: hex=${hexes.length} rgba=${rgbas.length}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it("Gate 4: zero text-transform: uppercase and zero border-radius > 6px in the clean CSS list", () => {
    const violations: string[] = [];
    for (const rel of CLEAN_CSS_FILES) {
      const full = path.join(PROTO_ROOT, rel);
      const raw = fs.readFileSync(full, "utf8");
      expect(raw.length, `expected non-empty CSS file ${rel}`).toBeGreaterThan(20);
      const css = stripCssComments(raw);
      if (/text-transform\s*:\s*uppercase/i.test(css)) {
        violations.push(`${rel}: contains text-transform: uppercase`);
      }
      for (const m of css.matchAll(/border-radius\s*:[^;{}]+/gi)) {
        const pxVals = [...m[0].matchAll(/(\d+(?:\.\d+)?)px/g)].map((x) => Number(x[1]));
        if (pxVals.some((n) => n > 6)) {
          violations.push(`${rel}: radius > 6px (${m[0].trim()})`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it("Gate 5: ui/tokens.css meets WCAG AA (>= 4.5:1) for every semantic text pair in both themes", () => {
    const tokensCss = fs.readFileSync(path.join(PROTO_ROOT, "ui/tokens.css"), "utf8");
    expect(tokensCss.length).toBeGreaterThan(1_000);
    const light = extractCssVarBlock(tokensCss, /:root,\s*\[data-theme="light"\],\s*\.obs-shell\[data-screen\]\[data-theme="light"\]/);
    const dark = extractCssVarBlock(
      tokensCss,
      /\[data-theme="dark"\],\s*\.obs-shell\[data-screen\]\[data-theme="dark"\]/,
    );
    const shared = extractCssVarBlock(tokensCss, /:root,\s*\[data-theme="light"\],\s*\[data-theme="dark"\]/);

    // Verify Amendment 3 directly on light theme tokens & .ui-btn--warm
    expect(light["--dawn-ink"]?.toLowerCase()).toBe("#a34a17");
    expect(tokensCss).toMatch(/\.ui-btn--warm\s*\{[^}]*color\s*:\s*var\(--surface\)/);

    const primaryFg = parseHexRgb(shared["--primary-foreground"]!);

    for (const [themeName, vars] of [
      ["light", light],
      ["dark", dark],
    ] as const) {
      const bg = parseHexRgb(vars["--bg"]!);
      const surface = parseHexRgb(vars["--surface"]!);
      const ink = parseHexRgb(vars["--ink"]!);
      const dawnOrange = parseHexRgb(vars["--dawn-orange"]!);
      const dawnInk = parseHexRgb(vars["--dawn-ink"]!);
      const lapis = parseHexRgb(vars["--lapis"]!);
      const vermilion = parseHexRgb(vars["--vermilion"]!);
      const cSignal = parseHexRgb(vars["--c-signal"]!);
      const cGoods = parseHexRgb(vars["--c-goods"]!);
      const cFired = parseHexRgb(vars["--c-fired"]!);
      // --muted-foreground: color-mix(in srgb, var(--ink) 70%, var(--bg))
      const muted = mixRgb(ink, 0.7, bg);

      const pairs: Array<[string, [number, number, number], [number, number, number]]> = [
        ["--ink on --bg", ink, bg],
        ["--ink on --surface", ink, surface],
        ["--muted-foreground on --bg", muted, bg],
        ["--muted-foreground on --surface", muted, surface],
        ["--dawn-ink on --bg", dawnInk, bg],
        ["--dawn-ink on --surface", dawnInk, surface],
        ["--primary-foreground on --primary", primaryFg, dawnOrange],
        ["--surface on --dawn-ink (.ui-btn--warm)", surface, dawnInk],
        ["--lapis on --bg", lapis, bg],
        ["--vermilion on --bg", vermilion, bg],
        ["--c-signal on --bg", cSignal, bg],
        ["--c-goods on --bg", cGoods, bg],
        ["--c-fired on --bg", cFired, bg],
      ];

      for (const [label, fg, ground] of pairs) {
        const ratio = contrastRatio(fg, ground);
        expect(ratio, `${themeName} ${label} (${ratio.toFixed(2)}:1)`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("Gate 6: shared partyName/formatters & shipment record integrity (expanded by Track B)", () => {
    expect(partyName("castle", "castle")).toBe("Citadel");
    expect(partyName("harbor", "harbor")).toBe("Harbor");
    expect(plural(1, "agent")).toBe("1 agent");
    expect(plural(20, "agent")).toBe("20 agents");
    expect(formatPolicyThroughput(16, 28, 19)).toBe("16 of 28 policies ran · 19 runs");
    expect(formatPolicyThroughput(1, 1, 1)).toBe("1 of 1 policy ran · 1 run");

    // Owner amendment check: once Track B lands `shipmentRecord()` / shipment prose,
    // verify zero literal quotation marks (“ ”) around walker/shipment commentary.
    if (SPRINT8_TRACK_GATES.TRACK_B_DONE) {
      const shipmentSrc = fs.readFileSync(
        path.join(PROTO_ROOT, "ui/shipment/shipment-inspector.tsx"),
        "utf8",
      );
      expect(shipmentSrc).not.toMatch(/[“”]/);
    }
  });

  it("Gate 7: single definitions — wonder table, governor state, goods order & painted WebP icons, recorded castle level", () => {
    // 1. One canonical wonder table (`ui/achievements/milestones.ts`)
    expect(ORDER_OF_MAGNITUDE_WONDERS).toBe(WONDERS);
    expect(WONDERS).toHaveLength(8);
    expect(resolveUnlockedWonders(11_050_909)).toHaveLength(5);
    expect(highestUnlockedWonderKey(11_050_909)).toBe("wonderColosseum");

    const provSrc = fs.readFileSync(path.join(PROTO_ROOT, "ui/monument-provenance.tsx"), "utf8");
    const scrollsSrc = fs.readFileSync(path.join(PROTO_ROOT, "ui/proclamation-scrolls.tsx"), "utf8");
    expect(provSrc).not.toMatch(/export const ORDER_OF_MAGNITUDE_WONDERS\s*:/);
    expect(scrollsSrc).not.toMatch(/const WONDER_MILESTONES\s*:/);

    // 2. One governor state rule (`resolveGovernorState`)
    const counts = summarizeGovernorStates(
      [
        { awake: true, firingsToday: 4 },
        { awake: false, firingsToday: 3 },
        { awake: false, firingsToday: 0 },
      ],
      false,
    );
    expect(counts).toEqual({ awake: 1, automated: 1, asleep: 1, removed: 0, total: 3 });
    expect(formatGovernorStateSummary(counts, false)).toBe("1 awake · 1 automated · 1 asleep");
    expect(resolveGovernorState({ awake: true, firingsToday: 0 }, true)).toBe("removed");

    // 3. One goods order (`GOOD_ORDER`) with all 10 painted gouache WebP assets present on disk
    expect(GOOD_ORDER).toHaveLength(10);
    for (const good of GOOD_ORDER) {
      expect(goodIconUrl(good)).toContain(`/icons/resources/${good}.webp`);
      const assetPath = path.join(VIEWER_ROOT, "public/icons/resources", `${good}.webp`);
      expect(fs.existsSync(assetPath), `missing painted icon ${assetPath}`).toBe(true);
    }
    const indexSrc = fs.readFileSync(path.join(PROTO_ROOT, "index.tsx"), "utf8");
    expect(indexSrc).not.toMatch(/ERIDU_GOODS_ORDER/);

    // 4. `resolveRecordedCastleLevel` ignores preview override (Law 3)
    const sampleFrame = {
      castle: { level: 3, monumentsBuilt: [], monumentsInProgress: [], openOrders: 0, openTraders: 0 },
    };
    expect(resolveRecordedCastleLevel(sampleFrame, 12)).toBe(3);
    expect(resolveRecordedCastleLevel(sampleFrame, 4)).toBe(3);
  });

  it("Gate 8: critical CSS tokens in index.html equal ui/tokens.css (enforced when Track D lands)", () => {
    const tokensCss = fs.readFileSync(path.join(PROTO_ROOT, "ui/tokens.css"), "utf8");
    const light = extractCssVarBlock(tokensCss, /:root,\s*\[data-theme="light"\],\s*\.obs-shell\[data-screen\]\[data-theme="light"\]/);
    const dark = extractCssVarBlock(
      tokensCss,
      /\[data-theme="dark"\],\s*\.obs-shell\[data-screen\]\[data-theme="dark"\]/,
    );

    // Always verify ui/tokens.css itself carries the 6 core tokens in both themes
    for (const key of ["--bg", "--surface", "--ink", "--dawn-orange", "--dawn-ink", "--lapis"]) {
      expect(light[key], `light ${key}`).toBeTruthy();
      expect(dark[key], `dark ${key}`).toBeTruthy();
    }

    if (SPRINT8_TRACK_GATES.TRACK_D_DONE) {
      const html = fs.readFileSync(path.join(VIEWER_ROOT, "index.html"), "utf8");
      const styleMatch = html.match(/<style id="arrival-critical">([\s\S]*?)<\/style>/);
      expect(styleMatch).not.toBeNull();
      const crit = styleMatch![1]!;
      for (const key of ["--bg", "--surface", "--ink", "--dawn-orange", "--dawn-ink", "--lapis"]) {
        expect(crit).toContain(`${key}:${light[key]}`);
        expect(crit).toContain(`${key}:${dark[key]}`);
      }
    }
  });
});
