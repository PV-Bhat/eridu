import { expect, it } from "vitest";
import html from "../../../index.html?raw";
import { NAV } from "../../site/routes";
import { inCity, safeReturnPath, screenFromSearch } from "./screens";
import { buildShareLinkUrl, parseShareLinkUrl } from "../share-link";

/** Runs the head script of `index.html` for one address. */
function boot(address: string, { built, saved = null, system = "light" }: { built?: string; saved?: string | null; system?: string } = {}) {
  const url = new URL(address, "https://openeridu.com");
  const dataset: Record<string, string> = built ? { built } : {};
  const preloads: string[] = [];
  const out = { dataset, preloads, address: url.pathname + url.search, replaced: null as string | null };
  new Function("document", "location", "history", "localStorage", "matchMedia", html.match(/<script>([\s\S]*?)<\/script>/)![1]!)(
    {
      documentElement: { dataset },
      createElement: () => ({}),
      head: { append: (link: { href: string }) => preloads.push(link.href) },
    },
    { pathname: url.pathname, search: url.search, hash: url.hash, replace: (to: string) => (out.replaced = to) },
    { replaceState: (_: unknown, __: string, to: string) => (out.address = to) },
    { getItem: () => saved },
    () => ({ matches: system === "dark" }),
  );
  return out;
}

it("gives every old and new link one address, and the head script and the viewer agree on it", () => {
  for (const [from, [to, screen]] of Object.entries({
    "/": ["/", "home"],
    "/?screen=home": ["/", "home"],
    "/bench": ["/bench", "bench"],
    "/bench.html": ["/bench.html", "bench"],
    "/data": ["/data", "data"],
    "/?screen=play": ["/explore", "explore"],
    "/?screen=research&finding=imports": ["/research?finding=imports", "research"],
    "/?screen=research&tab=data": ["/data", "data"],
    "/?screen=research&chapter=intro": ["/explore?screen=research&chapter=intro", "research"],
    "/?screen=studio": ["/explore?screen=studio", "studio"],
    "/?screen=tutorial&step=2": ["/explore?screen=tutorial&step=2", "tutorial"],
    "/?screen=watch&ep=1": ["/watch?ep=1", "watch"],
    "/?screen=explore": ["/explore", "explore"],
    "/?screen=swarm": ["/swarm", "swarm"],
    "/?game=x": ["/swarm?game=x", "swarm"],
    "/?screen=play&game=x": ["/swarm?game=x", "swarm"],
    "/?run=a&day=12": ["/explore?run=a&day=12", "explore"],
    "/?city=x": ["/explore?city=x", "explore"],
    "/?ep=1": ["/watch?ep=1", "watch"],
    "/?classic": ["/explore?classic=", "explore"],
    "/?gallery": ["/explore?gallery=", "explore"],
    "/?cinema&run=x": ["/explore?cinema=&run=x", "explore"],
    "/no-such-page": ["/", "home"],
    "/eridu/?screen=play": ["/eridu/explore", "explore"],
  } as Record<string, [string, string]>)) {
    const page = boot(from);
    expect(page.address, from).toBe(to);
    const [path, search = ""] = to.split("?");
    expect(screenFromSearch(search && "?" + search, path), from).toBe(screen);
    const light = !inCity(screen as "home") && !to.includes("/explore");
    expect(page.dataset.boot, from).toBe(light ? "site" : /classic|gallery|cinema/.test(from) ? "viewer" : "game");
    expect(page.preloads.length > 0, from).toBe(light);
  }
});

it("sends a visitor to another file only when the built page holds a different screen", () => {
  expect(boot("/?screen=play", { built: "home" })).toMatchObject({ replaced: "/explore", dataset: { boot: "moved" } });
  expect(boot("/explore?screen=studio", { built: "explore" }).replaced).toBeNull();
  expect(boot("/bench", { built: "bench" }).replaced).toBeNull();
});

it("follows the system theme until the visitor picks one", () => {
  expect(boot("/", { system: "dark" }).dataset.theme).toBe("dark");
  expect(boot("/", { system: "light" }).dataset.theme).toBe("light");
  expect(boot("/", { system: "dark", saved: "light" }).dataset.theme).toBe("light");
  expect(boot("/", { system: "light", saved: "dark" }).dataset.theme).toBe("dark");
  expect(boot("/", { system: "dark" }).preloads).toContain("./sky/golden-night.avif");
});

it("keeps the static header and home page in step with the routes", () => {
  const nav = /<nav id="site-nav"[^>]*>(.*?)<\/nav>/.exec(html)![1]!;
  expect([...nav.matchAll(/href="\.\/(\w+)">([^<]+)</g)].map((m) => ({ screen: m[1], label: m[2] }))).toEqual(NAV);
  expect(html).toContain('<div id="arrival" hidden');
  expect(html).toContain("<h1>Can twenty AIs build a better city than one?</h1>");
  expect(html).toContain(
    "Project ERiDU is an open research environment for studying collective intelligence and AI agent swarms, from scaling to alignment and observability.",
  );
});

it("round-trips an inspection and each tutorial checkpoint", () => {
  for (const state of [
    { screen: "research" as const, finding: "talk-trade" },
    { screen: "bench" as const },
    { screen: "data" as const },
    ...[1, 2, 3, 4, 5, 6].map((step) => ({ screen: "tutorial" as const, step })),
  ]) {
    expect(parseShareLinkUrl(buildShareLinkUrl("https://openeridu.com/", state))).toEqual(state);
  }
  expect(buildShareLinkUrl("https://openeridu.com/bench", { screen: "explore", run: "a" })).toBe("https://openeridu.com/explore?run=a");
  expect(parseShareLinkUrl("?screen=play&game=g-7f3a&run=runs%2Fg-7f3a%2Flive&day=12")).toMatchObject({
    screen: "swarm",
    game: "g-7f3a",
    run: "runs/g-7f3a/live",
    day: 12,
  });
  expect(parseShareLinkUrl("?screen=tutorial&step=7").step).toBeUndefined();
});

it("returns only to a page on this site", () => {
  expect(safeReturnPath("?returnTo=%2Fresearch%3Ffinding%3Dparity")).toBe("/research?finding=parity");
  for (const bad of ["https://evil.test/", "//evil.test/", "/\\evil.test", "javascript:alert(1)", ""]) {
    expect(safeReturnPath("?returnTo=" + encodeURIComponent(bad)), bad).toBeNull();
  }
  expect(safeReturnPath("")).toBeNull();
});
