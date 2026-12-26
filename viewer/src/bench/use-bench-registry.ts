import { useEffect, useState } from "preact/hooks";
import { resolvePublicUrl } from "../public-url";
import { loadBenchRegistry, loadLensSlice, type BenchLensSlice, type BenchRegistry, type BenchRun } from "./registry";

export interface BenchLoad<T> {
  readonly data: T | null;
  readonly error: string | null;
}

function useLoad<T>(key: string | null, load: () => Promise<T | null>): BenchLoad<T> {
  const [state, setState] = useState<BenchLoad<T>>({ data: null, error: null });
  useEffect(() => {
    let live = true;
    setState({ data: null, error: null });
    if (key === null) return;
    load().then(
      (data) => live && setState({ data, error: null }),
      (e) => live && setState({ data: null, error: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      live = false;
    };
  }, [key]);
  return state;
}

/** The registry, fetched once per page. */
export const useBenchRegistry = (): BenchLoad<BenchRegistry> => useLoad("registry", () => loadBenchRegistry(resolvePublicUrl));

/** The daily lens series of one run. Data stays null for a run without one. */
export const useLensSlice = (run: BenchRun | null): BenchLoad<BenchLensSlice> =>
  useLoad(run?.id ?? null, () => (run ? loadLensSlice(run, resolvePublicUrl) : Promise.resolve(null)));
