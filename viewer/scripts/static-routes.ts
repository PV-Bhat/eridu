/**
 * One HTML file per screen, written after the build: `index.html` for Home, `bench.html` for `/bench`, and so on.
 * Each file has the title, description and social card of its screen, so a crawler without JavaScript reads the right
 * one. Each file also holds its own screen only, and preloads only the scripts that this screen runs.
 *
 * `index.html` in the source holds every screen between `<!--site-->` and `<!--viewer-->` marks. The dev server uses it as is.
 */
import fs from "node:fs";
import path from "node:path";
import { renderHeadTagsHtml, resolvePlatformSeo, type PlatformSeoMetadata } from "../src/prototype/platform-seo";
import type { RoutedScreen, SitePage } from "../src/site/routes";

interface Chunk {
  type: string;
  fileName: string;
  imports?: string[];
  moduleIds?: string[];
  viteMetadata?: { importedCss?: Set<string> };
}

const SITE_ENTRY: Readonly<Record<Exclude<SitePage, "home">, string>> = {
  bench: "src/site/bench/index.tsx",
  research: "src/site/research/index.tsx",
  data: "src/site/data/index.tsx",
};
/** What Explore runs before its first frame. The prefetch from a light page fetches all of it, at low priority. */
const VIEWER_ENTRY = ["src/viewer-boot.ts", "src/main.tsx", "src/prototype/index.tsx", "src/prototype/scene.ts"] as const;

/** What a viewer page preloads. The interface code is not here: it would compete with the arrival screen for bandwidth. */
const VIEWER_PRELOAD = /(?:^|\/)(?:vendor-three|shared-engine|scene)-[^/]+\.js$/;

/** The first paint of a page, and its text for a reader without JavaScript. The page script replaces it. */
const FIRST_PAINT: Readonly<Record<Exclude<SitePage, "home">, { title: string; lead: string }>> = {
  bench: { title: "Headcount Bench", lead: "Does a team of AI agents build more than the same agents working alone?" },
  research: { title: "Research", lead: "What teams of AI agents do as they grow." },
  data: { title: "Data", lead: "Every completed run, free to use under the MIT license." },
};

const isSite = (screen: RoutedScreen): screen is SitePage =>
  screen === "home" || screen === "bench" || screen === "research" || screen === "data";

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
/** Removes every block between the marks. Home has two: its harbor behind the header and its hero in the page. */
const drop = (html: string, mark: string) => html.replace(new RegExp(`<!--${mark}-->[\\s\\S]*?<!--/${mark}-->\\n?`, "g"), "");

/** The scripts and styles that a set of modules needs at once, in load order. */
function filesOf(bundle: Record<string, Chunk>, modules: readonly string[]): string[] {
  const seen = new Set<string>();
  const visit = (chunk: Chunk | undefined) => {
    if (!chunk || seen.has(chunk.fileName)) return;
    seen.add(chunk.fileName);
    chunk.viteMetadata?.importedCss?.forEach((css) => seen.add(css));
    chunk.imports?.forEach((file) => visit(bundle[file]));
  };
  for (const id of modules) {
    const chunk = Object.values(bundle).find((c) => c.moduleIds?.some((m) => m.replace(/\\/g, "/").endsWith("/" + id)));
    if (!chunk) throw new Error(`The build has no chunk for ${id}`);
    visit(chunk);
  }
  return [...seen];
}

function withHead(html: string, meta: PlatformSeoMetadata): string {
  let out = html.replace(/<title>[\s\S]*?<\/title>\n?/, "").replace(/<script id="eridu-jsonld"[\s\S]*?<\/script>\n?/, "");
  for (const { tag, attrs } of meta.metaTags) {
    const [key, value] = tag === "link" ? ["rel", attrs.rel] : attrs.name ? ["name", attrs.name] : ["property", attrs.property];
    out = out.replace(new RegExp(`<${tag} ${key}="${value}"[^>]*>\\n?`), "");
  }
  return out.replace(/(<meta name="viewport"[^>]*>\n?)/, (viewport) => viewport + renderHeadTagsHtml(meta) + "\n");
}

export function routePages(source: string, bundle: Record<string, Chunk>, base: string, siteUrl: string, version: string) {
  const screens: readonly RoutedScreen[] = ["home", "bench", "research", "data", "explore", "watch", "swarm"];
  const viewerFiles = filesOf(bundle, VIEWER_ENTRY).map((file) => base + file);
  const viewerPreload = [...filesOf(bundle, ["src/viewer-boot.ts"]).map((file) => base + file), ...viewerFiles.filter((f) => VIEWER_PRELOAD.test(f))];
  return screens.map((screen) => {
    let html = source.replace(/<html lang="en"/, `<html lang="en" data-built="${screen}"`);
    const site = isSite(screen);
    html = drop(html, site ? "viewer" : "site");
    if (site) html = html.replace(/\/\*viewer\*\/[\s\S]*?\/\*\/viewer\*\//, "");
    const meta = resolvePlatformSeo({ screen }, { siteUrl, version });
    if (screen !== "home") html = withHead(html, meta);
    if (site && screen !== "home") {
      const { title, lead } = FIRST_PAINT[screen];
      html = drop(html, "home").replace(
        '<main id="page">',
        `<main id="page"><div class="page"><h1>${escape(title)}</h1><p class="lead">${escape(lead)}</p></div>`,
      );
      if (screen !== "bench") html = html.replace(/<noscript>[\s\S]*?<\/noscript>\n?/, "");
    }
    if (!site) {
      html = html.replace(
        '<div id="app"></div>',
        `<div id="app"></div>\n<noscript><h1>${escape(meta.title)}</h1><p>${escape(meta.description)}</p><p>This screen is a 3D scene and needs JavaScript. <a href="./bench">Read the benchmark</a>.</p></noscript>`,
      );
    }
    const preload = site ? (screen === "home" ? [] : filesOf(bundle, [SITE_ENTRY[screen]]).map((file) => base + file)) : [...new Set(viewerPreload)];
    const tags = preload
      .filter((href) => !html.includes(`href="${href}"`) && !html.includes(`src="${href}"`))
      .map((href) =>
        href.endsWith(".css")
          ? `<link rel="stylesheet" crossorigin href="${href}">`
          : `<link rel="modulepreload" crossorigin href="${href}">`,
      );
    if (site) tags.push(`<meta name="eridu-viewer-files" content="${viewerFiles.join(" ")}">`);
    html = html.replace("</head>", tags.join("\n") + "\n</head>").replace(/<!--\/?(?:site|viewer|home)-->\n?/g, "");
    return { file: screen === "home" ? "index.html" : `${screen}.html`, html };
  });
}

export function writeRoutePages(outDir: string, bundle: Record<string, Chunk>, base: string, siteUrl: string, version: string) {
  const source = fs.readFileSync(path.join(outDir, "index.html"), "utf8");
  for (const { file, html } of routePages(source, bundle, base, siteUrl, version)) {
    fs.writeFileSync(path.join(outDir, file), html, "utf8");
  }
}
