/**
 * Resolve any public/static asset or API path cleanly against Vite's `import.meta.env.BASE_URL`
 * (works identically on root domains `'/'`, relative `'./'`, and GitHub Pages subpaths `'/Eridu-e11/'`).
 */
export function resolvePublicUrl(rawPath: string, baseOverride?: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) return "";
  if (/^(?:https?:|data:|blob:)/i.test(trimmed)) return trimmed;
  const rawBase =
    baseOverride !== undefined
      ? baseOverride
      : ((typeof import.meta !== "undefined" &&
          (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL) ||
        "/");
  const normBase = rawBase === "" ? "/" : rawBase.endsWith("/") ? rawBase : `${rawBase}/`;
  const cleanRel = trimmed.replace(/^\/+/, "");
  if (normBase !== "/" && normBase !== "./" && trimmed.startsWith(normBase)) {
    return trimmed;
  }
  return `${normBase}${cleanRel}`;
}
