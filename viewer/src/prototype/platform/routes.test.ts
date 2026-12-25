import { expect, it } from "vitest";
import html from "../../../index.html?raw";
import { inCity, platformOf, screenFromSearch } from "./screens";
import { buildShareLinkUrl, parseShareLinkUrl } from "../share-link";
it("keeps first paint and routed platform in agreement", () => {
  const boot = new Function(
    "document",
    "location",
    "localStorage",
    html.match(/<script>([\s\S]*?)<\/script>/)![1]!,
  );
  for (const [query, screen] of Object.entries({
    "": "home",
    "screen=home": "home",
    "screen=play": "play",
    "screen=research&finding=imports": "research",
    "screen=studio": "studio",
    "screen=tutorial": "tutorial",
    "screen=watch": "watch",
    "screen=explore": "explore",
    "screen=swarm": "swarm",
    "game=x": "swarm",
    "screen=play&game=x": "swarm",
    "run=a": "explore",
    "city=x": "explore",
    "ep=1": "watch",
    classic: "explore",
    gallery: "explore",
    "cinema&run=x": "explore",
  })) {
    const dataset: { boot?: string } = {};
    let preloaded = false;
    boot(
      {
        documentElement: { dataset },
        createElement: () => ({}),
        head: {
          append: () => {
            preloaded = true;
          },
        },
      },
      { search: "?" + query },
      { getItem: () => null },
    );
    const route = screenFromSearch("?" + query);
    expect(route, query).toBe(screen);
    expect(platformOf(route)).toBe(screen === "home" ? "site" : screen === "research" ? "research" : "play");
    expect(dataset.boot, query).toBe(
      inCity(route) && !/(classic|gallery|cinema)/.test(query) ? "game" : "site",
    );
    expect(preloaded).toBe(dataset.boot === "site");
  }
  expect(html).toContain('<div id="arrival" hidden');
  expect(html).toContain("<h1>Can twenty AIs build a better city than one?</h1>");
});
it("round-trips an inspection and each tutorial checkpoint", () => {
  for (const state of [
    { screen: "research" as const, finding: "talk-trade" },
    ...[1, 2, 3, 4, 5, 6].map((step) => ({ screen: "tutorial" as const, step })),
  ]) {
    expect(parseShareLinkUrl(buildShareLinkUrl("https://openeridu.com/", state))).toEqual(state);
  }
  expect(parseShareLinkUrl("?screen=play&game=g-7f3a&run=runs%2Fg-7f3a%2Flive&day=12")).toMatchObject({
    screen: "swarm",
    game: "g-7f3a",
    run: "runs/g-7f3a/live",
    day: 12,
  });
  expect(parseShareLinkUrl("?screen=tutorial&step=7").step).toBeUndefined();
});
