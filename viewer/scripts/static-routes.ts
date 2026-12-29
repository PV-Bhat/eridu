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
  guide: "src/site/guide/index.tsx",
  bench: "src/site/bench/index.tsx",
  research: "src/site/research/index.tsx",
  data: "src/site/data/index.tsx",
};
/** What Explore runs before its first frame. The prefetch from a light page fetches all of it, at low priority. */
const VIEWER_ENTRY = ["src/viewer-boot.ts", "src/main.tsx", "src/prototype/index.tsx", "src/prototype/scene.ts"] as const;

/** What a viewer page preloads. The interface code is not here: it would compete with the arrival screen for bandwidth. */
const VIEWER_PRELOAD = /(?:^|\/)(?:vendor-three|shared-engine|scene)-[^/]+\.js$/;

/** The first paint of a page, matched verbatim to its hydrated component to prevent hydration flash. */
const FIRST_PAINT: Readonly<Record<Exclude<SitePage, "home">, { eyebrow: string; title: string; lead: string }>> = {
  guide: {
    eyebrow: "Interactive Guide · Project ERiDU",
    title: "A city run by AI agents.",
    lead: "Each governor starts with a small estate and 100 days to build. Drag, click, and test how the economy, policies, and ERiDU Explorer actually work.",
  },
  bench: {
    eyebrow: "Open ERiDU · Headcount Bench",
    title: "Benchmarks",
    lead: "Headcount Bench evaluates whether a team of AI agents builds more than the same agents working alone.",
  },
  research: {
    eyebrow: "Open ERiDU · Research Benchmarks & Findings",
    title: "What happens when AI agents build together.",
    lead: "Empirical findings from Project ERiDU and Headcount Bench: scaling parity, commitment gaps, strict job boundaries, covert capture, policy reuse, and zero-AI continuation across 100 active days and 300 autonomous days.",
  },
  data: {
    eyebrow: "Open ERiDU · Data Archive",
    title: "Open ERiDU Data",
    lead: "294 completed runs from 4 labs (263 benchmark, 31 pilot; 199 frozen cities). Free to use under the MIT license.",
  },
};

const isSite = (screen: RoutedScreen): screen is SitePage =>
  screen === "home" || screen === "guide" || screen === "bench" || screen === "research" || screen === "data";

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
  const screens: readonly RoutedScreen[] = ["home", "guide", "bench", "research", "data", "explore", "watch", "swarm"];
  const viewerUiFiles = filesOf(bundle, ["src/viewer-boot.ts"]).map((file) => base + file);
  const viewerAllFiles = filesOf(bundle, VIEWER_ENTRY).map((file) => base + file);
  const viewerSceneFiles = [...new Set(viewerAllFiles.filter((f) => VIEWER_PRELOAD.test(f)))];
  const viewerPreload = [...new Set([...viewerUiFiles, ...viewerSceneFiles])];
  return screens.map((screen) => {
    let html = source.replace(/<html lang="en"/, `<html lang="en" data-built="${screen}"`);
    const site = isSite(screen);
    html = drop(html, site ? "viewer" : "site");
    if (site) html = html.replace(/\/\*viewer\*\/[\s\S]*?\/\*\/viewer\*\//, "");
    const meta = resolvePlatformSeo({ screen }, { siteUrl, version });
    if (screen !== "home") html = withHead(html, meta);
    if (site && screen !== "home") {
      const { eyebrow, title, lead } = FIRST_PAINT[screen];
      html = drop(html, "home").replace(
        '<main id="page">',
        `<main id="page"><div class="page"><p class="site-eyebrow">${escape(eyebrow)}</p><h1>${escape(title)}</h1><p class="lead">${escape(lead)}</p></div>`,
      );
      if (screen !== "bench") {
        html = html.replace(
          /<noscript>[\s\S]*?<\/noscript>\n?/,
          `<noscript><section class="prose"><p>Enable JavaScript for interactive charts and demonstrations. <a href="./bench">Benchmarks</a> · <a href="./research">Research</a> · <a href="./data">Data</a> · <a href="./guide">Guide</a> · <a href="./llms.txt">llms.txt</a></p></section></noscript>\n`,
        );
      }
    }
    if (!site) {
      html = html.replace(
        '<div id="app"></div>',
        `<div id="app"></div>\n<noscript><h1>${escape(meta.title)}</h1><p>${escape(meta.description)}</p><p>This screen is a 3D scene and needs JavaScript. <a href="./bench">Read the benchmark</a>.</p></noscript>`,
      );
    }
    // Keep bare /explore light (Hub loads first without blocking on Three.js); watch/swarm always boot 3D.
    const preload = site
      ? (screen === "home" ? [] : filesOf(bundle, [SITE_ENTRY[screen]]).map((file) => base + file))
      : (screen === "explore" ? viewerUiFiles : viewerPreload);
    const tags = preload
      .filter((href) => !html.includes(`href="${href}"`) && !html.includes(`src="${href}"`))
      .map((href) =>
        href.endsWith(".css")
          ? `<link rel="stylesheet" crossorigin href="${href}">`
          : `<link rel="modulepreload" crossorigin href="${href}">`,
      );
    if (site || screen === "explore") {
      tags.push(`<meta name="eridu-ui-files" content="${viewerUiFiles.join(" ")}">`);
      tags.push(`<meta name="eridu-scene-files" content="${viewerSceneFiles.join(" ")}">`);
      tags.push(`<meta name="eridu-viewer-files" content="${viewerUiFiles.join(" ")}">`);
    }
    html = html.replace("</head>", tags.join("\n") + "\n</head>").replace(/<!--\/?(?:site|viewer|home)-->\n?/g, "");
    return { file: screen === "home" ? "index.html" : `${screen}.html`, html };
  });
}

function renderNotFoundHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<meta name="theme-color" content="#121826" />
<title>Page not found | Open ERiDU</title>
<style>
:root{color-scheme:light dark;--bg:#f6f1e6;--ink:#1e1914;--muted:#5b5349;--rule:rgba(30,25,20,.13);--accent:#a34a17}
@media(prefers-color-scheme:dark){:root{--bg:#0b101d;--ink:#f4eee6;--muted:#b6bcc8;--rule:rgba(244,238,230,.11);--accent:#efb478}}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:var(--bg);color:var(--ink);font:400 16px/1.55 Inter,system-ui,-apple-system,sans-serif}
main{max-width:480px;padding:32px;border:1px solid var(--rule);border-radius:10px}
.eyebrow{margin:0 0 10px;font:500 12px/1.2 "IBM Plex Mono",ui-monospace,monospace;letter-spacing:.08em;text-transform:uppercase;color:var(--accent)}
h1{margin:0 0 12px;font:500 32px/1.15 Newsreader,Georgia,serif}
p{margin:0 0 20px;color:var(--muted)}
nav{display:flex;flex-wrap:wrap;gap:12px 18px}
a{color:var(--ink);font-weight:500;text-underline-offset:3px}
</style>
</head>
<body>
<main>
<p class="eyebrow">Open ERiDU · 404</p>
<h1>Nothing at this address.</h1>
<p>The page or file you requested does not exist on Open ERiDU.</p>
<nav aria-label="Primary pages"><a href="/">Home</a><a href="/guide">Guide</a><a href="/bench">Benchmarks</a><a href="/research">Research</a><a href="/explore">ERiDU Explorer</a><a href="/data">Data</a></nav>
</main>
</body>
</html>
`;
}

export function writeRoutePages(outDir: string, bundle: Record<string, Chunk>, base: string, siteUrl: string, version: string) {
  const source = fs.readFileSync(path.join(outDir, "index.html"), "utf8");
  for (const { file, html } of routePages(source, bundle, base, siteUrl, version)) {
    fs.writeFileSync(path.join(outDir, file), html, "utf8");
  }
  fs.writeFileSync(path.join(outDir, "404.html"), renderNotFoundHtml(), "utf8");
}
