import { describe, expect, it } from "vitest";

// Vitest returns an empty string for a `.css?raw` import, so the files are read from disk. The project has no Node types.
const { getBuiltinModule } = (globalThis as unknown as { process: { getBuiltinModule: (id: string) => unknown } }).process;
const fs = getBuiltinModule("node:fs") as { readFileSync(file: string, encoding: "utf8"): string };
const here = (import.meta as unknown as { dirname: string }).dirname;
const css = (file: string) => fs.readFileSync(`${here}/${file}`, "utf8").replace(/\r\n/g, "\n");

describe("panels fit the viewport", () => {
  it("lays out the phone episode controls as a symmetric 4-column grid below Step inside", () => {
    const platform = css("platform/platform.css");
    const columns = Number(platform.match(/\.ep-controls-row \{[^}]*repeat\((\d+), minmax\(0, 1fr\)\)/)![1]);
    const cell = Number(platform.match(/\.ep-player \.ep-ctl-btn \{ grid-column: span (\d+);/)![1]);
    expect(columns).toBe(4);
    expect(cell).toBe(1);
  });

  it("keeps the curtain toolbar clear of Settings and the inspectors", () => {
    const curtain = css("ui/curtain-overlay.css");
    const settings = Number(css("display-settings.css").match(/width:min\((\d+)px/)![1]);
    const gap = Number(css("display-settings.css").match(/right:(\d+)px;\s*left:auto/)![1]);
    const east = Number(curtain.match(/:has\(\.display-settings--right\)\) \{\s*--curtain-east: (\d+)px/)![1]);
    expect(east).toBeGreaterThanOrEqual(settings + gap + 16);
    const toolbar = curtain.match(/\.ui-inspector-frame\) \.eridu-curtain-toolbar \{[^}]*\}/)![0];
    expect(toolbar).toMatch(/left: .*var\(--curtain-east\)/);
    expect(toolbar).toMatch(/max-width: .*var\(--curtain-east\)/);
  });
});
