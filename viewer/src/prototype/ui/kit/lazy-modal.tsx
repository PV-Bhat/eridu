// Extracted from prototype/index.tsx in Sprint 8 Phase 0 (pure move).
import type { JSX } from "preact";
import { useEffect, useState } from "preact/hooks";

/** Zero-dependency Preact lazy component wrapper for dynamic-import code splitting (carves ~500 KB out of main.js). */
export function createLazyModal<P extends object>(
  loader: () => Promise<(props: P) => JSX.Element | null>,
  label: string,
) {
  type CompFn = (props: P) => JSX.Element | null;
  let cached: CompFn | null = null;
  let inflight: Promise<CompFn> | null = null;
  const preload = (): Promise<CompFn> => {
    if (cached) return Promise.resolve(cached);
    if (!inflight) {
      inflight = loader().then((fn) => {
        cached = fn;
        return fn;
      });
    }
    return inflight;
  };
  function LazyModalWrapper(props: P) {
    const [box, setBox] = useState<{ fn: CompFn } | null>(() => (cached ? { fn: cached } : null));
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      if (cached) {
        setBox({ fn: cached });
        return;
      }
      let alive = true;
      preload()
        .then((fn) => {
          if (alive) setBox({ fn });
        })
        .catch(() => {
          inflight = null;
          if (alive) setFailed(true);
        });
      return () => {
        alive = false;
      };
    }, []);
    if (box) {
      const Resolved = box.fn;
      return <Resolved {...props} />;
    }
    if (failed) {
      return (
        <div class="obs-lazy-loading" role="status" style="position:fixed;right:20px;bottom:84px;z-index:80;padding:8px 12px;background:var(--surface-elevated);border:1px solid var(--border-strong);border-radius:6px;font:500 12px/1.3 var(--font-sans);color:var(--foreground);">
          Failed to load {label}
        </div>
      );
    }
    return (
      <div class="obs-lazy-loading" role="status" aria-live="polite" style="position:fixed;right:20px;bottom:84px;z-index:80;padding:7px 12px;background:var(--surface-elevated);border:1px solid var(--border-strong);border-radius:6px;font:500 12px/1.3 var(--font-sans);color:var(--muted-foreground);">
        Loading {label}…
      </div>
    );
  }
  LazyModalWrapper.preload = preload;
  return LazyModalWrapper;
}
