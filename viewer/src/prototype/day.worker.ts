import { Run } from "../load";
import {
  buildFrameFromRealDay,
  loadDayEventsFast,
  resolvePublicUrl,
  type AgentChatMessage,
  type DayRequest,
  type DayWorkerRequest,
  type DayWorkerResult,
  type PackedFrameWorkerResult,
  type PackedRunBundleV1,
  type PackedWorkerRefResult,
  type ResearchDayFrame,
  type RunLoadProgressEvent,
} from "./run-adapter";
import { writePersistedDayFrame } from "./game-cache";

interface CachedWorkerPack {
  frames: ResearchDayFrame[];
  messages: AgentChatMessage[];
}

// Keep up to 2 decoded `.epack` bundles in worker RAM so first-frame hydration never wastes 15-35s
// re-stringifying & UTF-8 encoding all 100 frames (118-248 MB raw JSON) before returning Day 100!
const workerPackedCache = new Map<string, CachedWorkerPack>();
const MAX_WORKER_PACKED_CACHE = 2;

function cacheWorkerPack(source: string, pack: CachedWorkerPack): void {
  workerPackedCache.delete(source);
  while (workerPackedCache.size >= MAX_WORKER_PACKED_CACHE) {
    const oldest = workerPackedCache.keys().next().value;
    if (!oldest) break;
    workerPackedCache.delete(oldest);
  }
  workerPackedCache.set(source, pack);
}

function messagesThroughSorted(messages: readonly AgentChatMessage[], day: number): AgentChatMessage[] {
  if (messages.length === 0) return [];
  let lo = 0;
  let hi = messages.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (messages[mid]!.day <= day) lo = mid + 1;
    else hi = mid;
  }
  return messages.slice(0, lo);
}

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

/**
 * Zero-copy streaming `.epack` gunzip + parse: overlaps network streaming with `DecompressionStream("gzip")`
 * so 12-17 MB gzipped packs never allocate duplicate full-file byte arrays before parsing.
 */
async function decodePackedResponseInWorker<T>(res: Response, id: number): Promise<T> {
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
        phase: "decompress",
        loadedBytes: bytes.byteLength,
        totalBytes: totalBytes ?? bytes.byteLength,
        fraction: 1,
      } satisfies RunLoadProgressEvent,
    });
    const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
    if (isGzip && typeof DecompressionStream !== "undefined") {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
      return JSON.parse(await new Response(stream).text()) as T;
    }
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  }

  postMessage({
    id,
    progress: { phase: "download", loadedBytes: 0, totalBytes, fraction: 0 } satisfies RunLoadProgressEvent,
  });

  // Peek initial bytes to detect gzip magic without buffering the entire file.
  let firstChunk: Uint8Array | null = null;
  let loadedBytes = 0;
  let lastEmitAt = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      if (firstChunk === null) {
        firstChunk = value;
      } else {
        const prev: Uint8Array = firstChunk;
        const merged = new Uint8Array(prev.byteLength + value.byteLength);
        merged.set(prev, 0);
        merged.set(value, prev.byteLength);
        firstChunk = merged;
      }
      loadedBytes = firstChunk.byteLength;
      if (firstChunk.byteLength >= 2) break;
    }
  }
  if (!firstChunk || firstChunk.byteLength === 0) {
    throw new Error("Empty packed bundle");
  }
  const isGzip = firstChunk.byteLength >= 2 && firstChunk[0] === 0x1f && firstChunk[1] === 0x8b;
  let sentFirst = false;

  const progressStream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (!sentFirst) {
        sentFirst = true;
        controller.enqueue(firstChunk!);
        firstChunk = null;
        return;
      }
      const { done, value } = await reader.read();
      if (done) {
        postMessage({
          id,
          progress: {
            phase: "decompress",
            loadedBytes,
            totalBytes: totalBytes ?? loadedBytes,
            fraction: 1,
          } satisfies RunLoadProgressEvent,
        });
        controller.close();
        return;
      }
      if (value && value.byteLength > 0) {
        loadedBytes += value.byteLength;
        const now = typeof performance !== "undefined" ? performance.now() : Date.now();
        if (now - lastEmitAt >= 60) {
          lastEmitAt = now;
          const fraction = totalBytes
            ? Math.min(1, loadedBytes / totalBytes)
            : Math.min(0.95, 1 - Math.exp(-loadedBytes / 2_000_000));
          postMessage({
            id,
            progress: { phase: "download", loadedBytes, totalBytes, fraction } satisfies RunLoadProgressEvent,
          });
        }
        controller.enqueue(value);
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });

  const decodedStream =
    isGzip && typeof DecompressionStream !== "undefined"
      ? progressStream.pipeThrough(new DecompressionStream("gzip") as unknown as TransformStream<Uint8Array, Uint8Array>)
      : progressStream;
  const text = await new Response(decodedStream).text();
  return JSON.parse(text) as T;
}

// Keep the large raw snapshot, packed `.epack` decode, and AST/circuit compilation off the main thread.
// One short-lived Run per job also bounds retained snapshot memory.
onmessage = async ({ data }: { data: { id: number; input: DayWorkerRequest } }) => {
  const { id, input } = data;
  try {
    if ("kind" in input && input.kind === "getPackedFrame") {
      const cached = workerPackedCache.get(input.source);
      if (!cached || input.slot < 0 || input.slot >= cached.frames.length) {
        postMessage({ id, result: null });
        return;
      }
      const frame = cached.frames[input.slot]!;
      const result: PackedFrameWorkerResult = {
        kind: "packedFrame",
        slot: input.slot,
        frame,
        messages: messagesThroughSorted(cached.messages, frame.day),
      };
      postMessage({ id, result });
      return;
    }

    if ("kind" in input && input.kind === "decodePacked") {
      const url = resolvePublicUrl(input.packUrl, input.publicBase);
      const res = await fetch(url, { cache: "force-cache" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bundle = await decodePackedResponseInWorker<PackedRunBundleV1>(res, id);
      if (!bundle || !Array.isArray(bundle.frames) || bundle.frames.length === 0) {
        throw new Error("Malformed packed bundle");
      }
      const frames = bundle.frames.slice().sort((a, b) => a.day - b.day);
      const messages = Array.isArray(bundle.messages)
        ? bundle.messages.slice().sort((a, b) => a.day - b.day)
        : [];
      const days = frames.map((f) => f.day);
      const lastScore = frames.at(-1)?.score ?? null;
      cacheWorkerPack(input.source, { frames, messages });

      // Send ONLY the initial requested day (defaulting to the final day) immediately, avoiding
      // 100x JSON.stringify + 248 MB UTF-8 encoding stalls before first paint!
      const reqDay = typeof input.initialDay === "number" && input.initialDay > 0 ? Math.round(input.initialDay) : 0;
      const exactSlot = reqDay > 0 ? days.indexOf(reqDay) : -1;
      const initialSlot = exactSlot >= 0 ? exactSlot : frames.length - 1;
      const initialFrame = frames[initialSlot]!;
      const initialMessages = messagesThroughSorted(messages, initialFrame.day);
      const result: PackedWorkerRefResult = {
        kind: "packedWorkerRef",
        manifest: bundle.manifest,
        summary: Array.isArray(bundle.summary) ? bundle.summary : [],
        days,
        lastScore,
        initialSlot,
        initialFrame,
        initialMessages,
      };
      postMessage({ id, result });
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
