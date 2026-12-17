/**
 * OpenERiDU — Pure Dual-Surface Routing, Base-URL & Theme Helpers.
 *
 * Keeps `openeridu.com/` (Launch Atlas), `openeridu.com/viewer` (Dedicated 3D Observatory),
 * subpath deployments (e.g. `/eridu/`), and legacy `?classic=1` URLs cleanly separated and unit-testable.
 */

export type AppSurface = "launch" | "viewer" | "classic";
export type AtlasTheme = "light" | "dark";

export const ATLAS_THEME_STORAGE_KEY = "eridu.atlas.theme";

const VIEWER_PATH_SEGMENTS = new Set(["viewer", "observatory", "prototype"]);

const VIEWER_QUERY_KEYS = [
  "city",
  "run",
  "prototype",
  "findings",
  "day",
  "view",
  "panel",
  "era",
  "act",
  "zoom",
  "prod",
  "rival",
] as const;

/** Normalize a Vite `BASE_URL` into a leading-and-trailing-slash path prefix (`"/"` or `"/eridu/"`). */
export function normalizeBaseUrl(rawBase?: string): string {
  const raw = (rawBase ?? "/").trim();
  if (!raw || raw === "/" || raw === "./") return "/";
  const clean = raw.replace(/^\.+/, "").replace(/^\/+|\/+$/g, "");
  return clean ? `/${clean}/` : "/";
}

/** Prefix a root-relative path (`/corpus/...`, `/viewer?city=...`) with the active Vite `BASE_URL`. */
export function withBase(path: string, baseUrl?: string): string {
  if (/^(?:https?:|mailto:|#)/i.test(path)) return path;
  const base = normalizeBaseUrl(
    baseUrl ??
      (typeof import.meta !== "undefined" && import.meta.env && typeof import.meta.env.BASE_URL === "string"
        ? import.meta.env.BASE_URL
        : "/"),
  );
  const clean = path.replace(/^\/+/, "");
  if (!clean) return base;
  return `${base}${clean}`;
}

/** Strip the configured `baseUrl` prefix from `pathname` and normalize leading/trailing slashes. */
export function stripBasePath(pathname: string, baseUrl?: string): string {
  const base = normalizeBaseUrl(baseUrl);
  let p = pathname || "/";
  if (!p.startsWith("/")) p = `/${p}`;
  if (base !== "/") {
    const baseNoTrail = base.slice(0, -1);
    if (p === baseNoTrail || p === base) {
      p = "/";
    } else if (p.startsWith(base)) {
      p = `/${p.slice(base.length)}`;
    }
  }
  if (p.endsWith("/index.html")) {
    p = p.slice(0, -"/index.html".length) || "/";
  }
  return p.length > 1 ? p.replace(/\/+$/, "") : "/";
}

/**
 * Determine which top-level surface to mount:
 * - `/viewer`, `/observatory`, `/prototype` → `"viewer"`
 * - Any `?city=`, `?run=`, `?prototype=`, `?findings=`, `?day=`, `?view=`, `?panel=`, etc. → `"viewer"`
 *   (unless `?classic=1` is explicitly passed without a viewer path or `?prototype`)
 * - `?classic=1` without viewer path/prototype → `"classic"`
 * - Clean root `/` → `"launch"`
 */
export function resolveAppRoute(pathname: string, search: string, baseUrl?: string): AppSurface {
  const stripped = stripBasePath(pathname, baseUrl);
  const firstSegment = stripped.replace(/^\/+/, "").split("/")[0]?.toLowerCase() ?? "";
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);

  const isViewerPath = VIEWER_PATH_SEGMENTS.has(firstSegment);
  const hasPrototypeParam = params.has("prototype");
  const isClassic = params.has("classic");

  if (isViewerPath || hasPrototypeParam) {
    return "viewer";
  }
  if (isClassic) {
    return "classic";
  }
  for (const key of VIEWER_QUERY_KEYS) {
    if (params.has(key)) return "viewer";
  }
  return "launch";
}

/** Read persisted Archival Atlas theme (`"light"` parchment default, `"dark"` nocturnal folio). */
export function readAtlasTheme(): AtlasTheme {
  if (typeof window === "undefined") return "light";
  try {
    const saved = window.localStorage.getItem(ATLAS_THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // ignore storage restrictions
  }
  return "light";
}

/** Persist and apply Archival Atlas theme to `<html data-theme="...">`. */
export function syncAtlasTheme(theme: AtlasTheme): void {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = theme;
  }
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(ATLAS_THEME_STORAGE_KEY, theme);
    } catch {
      // ignore storage restrictions
    }
  }
}
