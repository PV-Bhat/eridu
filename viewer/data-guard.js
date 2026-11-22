// Which files the dev server may serve under /data/ (docs/viewer-design.md, section F).
// A request is served only when the file's real path (links and junctions resolved) lies inside an `observer/`
// folder of an allowed root, or inside a `private/` folder when private reading is switched on. Paths are compared
// on their real, case-folded form on Windows, so another spelling of a path cannot slip past the check.
import fs from "node:fs";
import path from "node:path";

const fold = (p) => (process.platform === "win32" ? p.toLowerCase() : p);

/** The real path of an allowed file, or null. */
export function allowedFile(roots, requested, allowPrivate) {
  let real;
  try {
    real = fs.realpathSync.native(requested);
  } catch {
    return null;
  }
  if (!fs.statSync(real).isFile()) return null;
  for (const root of roots) {
    let realRoot;
    try {
      realRoot = fs.realpathSync.native(root);
    } catch {
      continue;
    }
    const rel = path.relative(fold(realRoot), fold(real));
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) continue;
    const parts = rel.split(path.sep);
    if (parts.includes("observer")) return real;
    if (allowPrivate && parts.includes("private")) return real;
  }
  return null;
}
