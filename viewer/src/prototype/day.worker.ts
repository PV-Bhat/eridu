import { Run } from "../load";
import {
  buildFrameFromRealDay,
  loadDayEventsFast,
  resolvePublicUrl,
  type DayRequest,
  type DayWorkerResult,
} from "./run-adapter";
import { writePersistedDayFrame } from "./game-cache";

// Keep the large raw snapshot and AST/circuit compilation off the main thread.
// One short-lived Run per job also bounds retained snapshot memory.
// Cold Dawn #2: supports final-day (`day === maxDay`) decode by returning the
// authoritative `snapshotScore` alongside the compiled frame for continuation validation.
onmessage = async ({ data }: { data: { id: number; input: DayRequest } }) => {
  const { id, input } = data;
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
  } = input;
  try {
    const run = new Run(async (path) => {
      const response = await fetch(resolvePublicUrl("/data/" + source + "/" + path, publicBase), {
        cache: "no-store",
      });
      return response.ok ? response.text() : null;
    });
    run.manifest = manifest;
    run.summary = summary;
    const abort = new AbortController();
    const [snapshot, events] = await Promise.all([
      run.snapshot(day),
      loadDayEventsFast(source, run, day, abort.signal, false, publicBase),
    ]);
    if (events.eventsUnavailable) throw Error("Unavailable day");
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
