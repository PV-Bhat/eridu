import { paintFlock, startFlock } from "./swarm-art";

// Keep painting during synchronous asset extraction and shader warm-up.
let view: ReturnType<typeof paintFlock> | undefined;
let stop: (() => void) | undefined;
self.onmessage = ({ data }) => {
  if (data.surface) view = paintFlock(data.surface, (w, h) => new OffscreenCanvas(w, h));
  if (!view) return;
  stop?.();
  view.resize(data.width, data.height, data.scale);
  stop = startFlock(view, data.still);
};
