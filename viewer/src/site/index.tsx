/**
 * Entry of the light pages: Home, Benchmark, Research and Data.
 * Nothing here may import the 3D viewer. `scripts/check-site-bundle.mjs` fails the build if it does.
 */
import { buildShareLinkUrl } from "../prototype/share-link";
import { enhanceHeader } from "./shell/header";
import type { SitePage } from "./routes";
import type { DiveTarget } from "./research";

/** Research keeps its view in its own address, so that address is the way back from Explore. */
function exploreHref({ runId, day, lens, returnTo }: DiveTarget): string {
  const url = new URL(buildShareLinkUrl(location.origin + location.pathname, { screen: "explore", run: runId, day, lens }));
  if (returnTo) url.searchParams.set("returnTo", location.pathname + location.search);
  return url.href;
}

/** Home has no entry: it is static HTML in `index.html`. */
const PAGES: Record<Exclude<SitePage, "home">, () => Promise<() => preact.JSX.Element>> = {
  guide: () => import("./guide").then((m) => m.GuidePage),
  bench: () => import("./bench").then((m) => m.BenchPage),
  data: () => import("./data").then((m) => m.DataPage),
  research: () =>
    import("./research").then(
      ({ ResearchView }) =>
        () => <ResearchView onDiveToExplore={(target) => location.assign(exploreHref(target))} />,
    ),
};

export async function startSite(): Promise<void> {
  enhanceHeader();
  const page = document.documentElement.dataset.page as SitePage;
  if (page === "home") return;
  const [Page, { render }] = await Promise.all([PAGES[page](), import("preact")]);
  const root = document.getElementById("page")!;
  root.replaceChildren();
  render(<Page />, root);
}
