import { Run } from "../load";
import {
  buildFrameFromRealDay,
  loadDayEventsFast,
  resolvePublicUrl,
  slicePackedBundle,
  type DayRequest,
  type DayWorkerRequest,
  type DayWorkerResult,
  type PackedRunBundleV1,
  type PackedWorkerResult,
  type RunLoadProgressEvent,
} from "./run-adapter";
import { writePersistedDayFrame } from "./game-cache";

async function readResponseTextWithProgress(
  res: Response,
  id: number,
): Promise<string> {
  const rawLen = res.headers?.get?.("content-length");
  const parsedLen = rawLen ? Number.parseInt(rawLen, 10) : NaN;
  const totalBytes = Number.isFinite(parsedLen) && parsedLen > 0 ? parsedLen : null;
  const reader = res.body?.getReader?.();
  if (!reader) {
    const text = await res.text();
    const len = text.length;
    const progress: RunLoadProgressEvent = {
      phase: "download",
      loadedBytes: len,
      totalBytes: totalBytes ?? len,
      fraction: 1,
    };
    postMessage({ id, progress });
    return text;
  }
  const chunks: Uint8Array[] = [];
  let loadedBytes = 0;
  let lastEmitAt = 0;
  postMessage({
    id,
    progress: { phase: "download", loadedBytes: 0, totalBytes, fraction: 0 } satisfies RunLoadProgressEvent,
  });
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      chunks.push(value);
      loadedBytes += value.byteLength;
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (now - lastEmitAt >= 40) {
        lastEmitAt = now;
        const fraction = totalBytes
          ? Math.min(1, loadedBytes / totalBytes)
          : Math.min(0.95, 1 - Math.exp(-loadedBytes / 8_000_000));
        postMessage({
          id,
          progress: { phase: "download", loadedBytes, totalBytes, fraction } satisfies RunLoadProgressEvent,
        });
      }
    }
  }
  const combined = new Uint8Array(loadedBytes);
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i]!;
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  postMessage({
    id,
    progress: {
      phase: "download",
      loadedBytes,
      totalBytes: totalBytes ?? loadedBytes,
      fraction: 1,
    } satisfies RunLoadProgressEvent,
  });
  return new TextDecoder().decode(combined);
}

async function readResponseBytesWithProgress(
  res: Response,
  id: number,
): Promise<Uint8Array> {
  const rawLen = res.headers?.get?.("content-length");
  const parsedLen = rawLen ? Number.parseInt(rawLen, 10) : NaN;
  const totalBytes = Number.isFinite(parsedLen) && parsedLen > 0 ? parsedLen : null;
  const reader = res.body?.getReader?.();
  if (!reader) {
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    postMessage({
      id,
      progress: {
        phase: "download",
        loadedBytes: bytes.byteLength,
        totalBytes: totalBytes ?? bytes.byteLength,
        fraction: 1,
      } satisfies RunLoadProgressEvent,
    });
    return bytes;
  }
  const chunks: Uint8Array[] = [];
  let loadedBytes = 0;
  let lastEmitAt = 0;
  postMessage({
    id,
    progress: { phase: "download", loadedBytes: 0, totalBytes, fraction: 0 } satisfies RunLoadProgressEvent,
  });
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      chunks.push(value);
      loadedBytes += value.byteLength;
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (now - lastEmitAt >= 40) {
        lastEmitAt = now;
        const fraction = totalBytes
          ? Math.min(1, loadedBytes / totalBytes)
          : Math.min(0.95, 1 - Math.exp(-loadedBytes / 2_000_000));
        postMessage({
          id,
          progress: { phase: "download", loadedBytes, totalBytes, fraction } satisfies RunLoadProgressEvent,
        });
      }
    }
  }
  const combined = new Uint8Array(loadedBytes);
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i]!;
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  postMessage({
    id,
    progress: {
      phase: "download",
      loadedBytes,
      totalBytes: totalBytes ?? loadedBytes,
      fraction: 1,
    } satisfies RunLoadProgressEvent,
  });
  return combined;
}

async function decodeGzipOrJsonInWorker<T>(bytes: Uint8Array): Promise<T> {
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  if (isGzip && typeof DecompressionStream !== "undefined") {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream("gzip"));
    const text = await new Response(stream).text();
    return JSON.parse(text) as T;
  }
  const text = new TextDecoder().decode(bytes);
  return JSON.parse(text) as T;
}

// Keep the large raw snapshot, packed `.epack` decode, and AST/circuit compilation off the main thread.
// One short-lived Run per job also bounds retained snapshot memory.
// Sprint 6 (F7): Streams byte progress on BOTH loose snapshots and packed bundles, runs `Run.open()`
// in parallel via `Promise.all` when needed, and allows HTTP cache for immutable completed runs.
onmessage = async ({ data }: { data: { id: number; input: DayWorkerRequest } }) => {
  const { id, input } = data;
  try {
    if ("kind" in input && input.kind === "decodePacked") {
      const url = resolvePublicUrl(input.packUrl, input.publicBase);
      const res = await fetch(url, { cache: "force-cache" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bytes = await readResponseBytesWithProgress(res, id);
      postMessage({
        id,
        progress: {
          phase: "decompress",
          loadedBytes: bytes.byteLength,
          totalBytes: bytes.byteLength,
          fraction: 1,
        } satisfies RunLoadProgressEvent,
      });
      const bundle = await decodeGzipOrJsonInWorker<PackedRunBundleV1>(bytes);
      if (!bundle || !Array.isArray(bundle.frames) || bundle.frames.length === 0) {
        throw new Error("Malformed packed bundle");
      }
      // Each day goes as its own bytes, moved and not copied. The page parses only the days it shows.
      const { slices, transfer } = slicePackedBundle(bundle);
      const result: PackedWorkerResult = { kind: "packedSlices", slices };
      postMessage({ id, result }, { transfer });
      return;
    }

    const req = input as DayRequest;
    const {
      source,
      name,
      manifest,
      summary,
      day,
      afterlife,
      key,
      publicBase,
      wrapResult,
      deferPersist,
      reportProgress,
    } = req;
    const snapRelPath = `observer/snapshots/day-${String(day).padStart(3, "0")}.json`;
    const run = new Run(async (path) => {
      const response = await fetch(resolvePublicUrl("/data/" + source + "/" + path, publicBase), {
        cache: "default",
      });
      if (!response.ok) return null;
      if (reportProgress && path === snapRelPath) {
        return readResponseTextWithProgress(response, id);
      }
      return response.text();
    });
    if (manifest && Array.isArray(summary)) {
      run.manifest = manifest;
      run.summary = summary;
    } else {
      await run.open();
    }
    const abort = new AbortController();
    const [snapshot, events] = await Promise.all([
      run.snapshot(day),
      loadDayEventsFast(source, run, day, abort.signal, false, publicBase),
    ]);
    if (events.eventsUnavailable) throw Error("Unavailable day");
    if (reportProgress) {
      postMessage({
        id,
        progress: { phase: "hydrate", loadedBytes: 0, totalBytes: null, fraction: 1 } satisfies RunLoadProgressEvent,
      });
    }
    const frame = buildFrameFromRealDay(source, name, run, day, snapshot, null, events.events, null);
    frame.eventsUnavailable = false;
    frame.afterlifeResult = afterlife;
    if (afterlife.series) frame.afterlife = afterlife.series;
    const snapshotScore =
      typeof snapshot.score === "number" && Number.isFinite(snapshot.score)
        ? Math.round(snapshot.score)
        : null;
    if (wrapResult) {
      const payload: DayWorkerResult = { frame, snapshotScore };
      postMessage({ id, result: payload });
    } else {
      postMessage({ id, result: frame });
    }
    if (!deferPersist) {
      void writePersistedDayFrame(key, frame);
    }
  } catch {
    postMessage({ id, result: null });
  }
};
