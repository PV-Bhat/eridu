import { describe, expect, it } from "vitest";
import { buildShareLinkUrl, parseShareLinkUrl } from "./share-link";

const BASE = "https://eridu.local/";

describe("share-link round-trip (v12.1.0)", () => {
  it("1. bare URL resolves to Home (no screen param)", () => {
    const url = buildShareLinkUrl(BASE, {});
    expect(url).toBe(BASE);
    expect(parseShareLinkUrl(url)).toEqual({});
  });

  it("2. legacy ?run=&day=&lens= without screen opens Explore", () => {
    const parsed = parseShareLinkUrl("?run=astra-castle-n20-02&day=43&lens=trade");
    expect(parsed).toEqual({
      screen: "explore",
      run: "astra-castle-n20-02",
      day: 43,
      lens: "trade",
    });
  });

  it("3. legacy ?era=machine&act=2 maps to era: 'act2'", () => {
    const parsed = parseShareLinkUrl("?run=astra-castle-n3-02&era=machine&act=2&day=250");
    expect(parsed.screen).toBe("explore");
    expect(parsed.era).toBe("act2");
    expect(parsed.day).toBe(250);
  });

  it("4. preserves camera pose token", () => {
    const url = buildShareLinkUrl(BASE, {
      screen: "explore",
      run: "astra-castle-n20-02",
      pose: "12.5,40.0,-8.2,0,10,0",
    });
    expect(parseShareLinkUrl(url).pose).toBe("12.5,40.0,-8.2,0,10,0");
  });

  it("5. preserves followed seat token", () => {
    const url = buildShareLinkUrl(BASE, {
      screen: "explore",
      run: "astra-castle-n20-02",
      follow: "Agent-14",
    });
    expect(parseShareLinkUrl(url).follow).toBe("Agent-14");
  });

  it("6. preserves valid beat ID token", () => {
    const url = buildShareLinkUrl(BASE, {
      screen: "explore",
      run: "astra-castle-n20-02",
      day: 43,
      beat: "d43:e93",
    });
    expect(parseShareLinkUrl(url).beat).toBe("d43:e93");
  });

  it("7. rejects free-text prose in beat on both build and parse", () => {
    const prose = "Agent 14 delivered timber to the town hall and finished it!";
    const built = buildShareLinkUrl(BASE, {
      screen: "explore",
      run: "astra-castle-n20-02",
      beat: prose,
    });
    expect(built).not.toContain("beat=");
    const parsed = parseShareLinkUrl(`?screen=explore&run=astra-castle-n20-02&beat=${encodeURIComponent(prose)}`);
    expect(parsed.beat).toBeUndefined();
  });

  it("8. round-trips episode URL (screen=watch&ep=1&ch=3&t=41)", () => {
    const url = buildShareLinkUrl(BASE, {
      screen: "watch",
      ep: 1,
      ch: 3,
      t: 41,
    });
    expect(url).toBe(`${BASE}?screen=watch&ep=1&ch=3&t=41`);
    expect(parseShareLinkUrl(url)).toEqual({
      screen: "watch",
      ep: 1,
      ch: 3,
      t: 41,
    });
  });

  it("9. round-trips provenance link from=ep1.3@41", () => {
    const url = buildShareLinkUrl(BASE, {
      screen: "explore",
      run: "astra-castle-n20-02",
      day: 43,
      from: "ep1.3@41",
    });
    expect(parseShareLinkUrl(url)).toEqual({
      screen: "explore",
      run: "astra-castle-n20-02",
      day: 43,
      from: "ep1.3@41",
    });
  });

  it("10. round-trips curtain=awake:0.5", () => {
    const url = buildShareLinkUrl(BASE, {
      screen: "explore",
      run: "astra-castle-n20-02",
      curtain: "awake:0.5",
    });
    expect(parseShareLinkUrl(url).curtain).toBe("awake:0.5");
  });

  it("11. round-trips sky preset", () => {
    const url = buildShareLinkUrl(BASE, {
      screen: "explore",
      run: "astra-castle-n20-02",
      sky: "golden_hour",
    });
    expect(parseShareLinkUrl(url).sky).toBe("golden_hour");
  });

  it("12. round-trips screen=research and screen=studio", () => {
    const researchUrl = buildShareLinkUrl(BASE, { screen: "research" });
    const studioUrl = buildShareLinkUrl(BASE, { screen: "studio" });
    expect(parseShareLinkUrl(researchUrl)).toEqual({ screen: "research" });
    expect(parseShareLinkUrl(studioUrl)).toEqual({ screen: "studio" });
  });
});
