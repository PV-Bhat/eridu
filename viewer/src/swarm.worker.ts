import { paintFlock, startFlock } from "./swarm-art";

interface FlockWorkerMessage {
  surface?: OffscreenCanvas;
  width?: number;
  height?: number;
  scale?: number;
  still?: boolean;
  progress?: number;
}

// Keep painting during synchronous asset extraction and shader warm-up.
let view: ReturnType<typeof paintFlock> | undefined;
let stop: (() => void) | undefined;
let stillMode = false;

self.onmessage = ({ data }: MessageEvent<FlockWorkerMessage>) => {
  if (data.surface) view = paintFlock(data.surface, (w, h) => new OffscreenCanvas(w, h));
  if (!view) return;
  if (typeof data.progress === "number" && data.width === undefined) {
    view.setProgress(data.progress);
    if (stillMode) view.draw(0);
    return;
  }
  stop?.();
  stillMode = Boolean(data.still);
  if (typeof data.progress === "number") view.setProgress(data.progress);
  if (typeof data.width === "number" && typeof data.height === "number" && typeof data.scale === "number") {
    view.resize(data.width, data.height, data.scale);
    stop = startFlock(view, stillMode);
  }
};
