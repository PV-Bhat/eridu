// Split Viewer: Compare Two Runs (synced timeline + synchronous bidirectional Camera Lock + live Comparison Strip)
// OR Dual-Lens (Same Run: City left + Network right, synced to the exact same day and phase).
// Never refuses mismatched N or seeds — shows clear non-blocking amber chips instead.

import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { RunEntry } from "./app";
import { CityView, type CameraDelta, type CameraEndpoint, type CameraLockBridge, type CameraState, type ClockBus } from "./city";
import { openCachedRun, type Run } from "./load";
import { LiveNetwork } from "./network/live";
import { loadAll, type RunData } from "./story";

export type SplitMode = "dual" | "compare";

export interface CompareMetrics {
  dayA: number;
  dayB: number;
  nA: number;
  nB: number;
  wealthA: number;
  wealthB: number;
  perAgentA: number;
  perAgentB: number;
  wakesA: number;
  wakesB: number;
  firingsA: number;
  firingsB: number;
  crossReadsA: number;
  crossReadsB: number;
  differentN: boolean;
  differentSeed: boolean;
}

/** Pure relative camera delta helper (kept exported for compatibility). */
export function applyRelativeCamera(cur: CameraState, delta: Pick<CameraDelta, "dx" | "dz" | "zoomRatio">): CameraState {
  const ratio = Number.isFinite(delta.zoomRatio) && delta.zoomRatio > 0 ? delta.zoomRatio : 1;
  return {
    x: cur.x + delta.dx,
    z: cur.z + delta.dz,
    zoom: cur.zoom * ratio,
  };
}

/**
 * Pure castle-relative camera projection between two CityView panes.
 * - Same N (`sameN === true`): exact 1:1 `{ x, z, zoom }`.
 * - Different N: scales castle-relative `(x, z)` by `srcDefaultZoom / dstDefaultZoom` and `zoom` by
 *   `dstDefaultZoom / srcDefaultZoom`, so both panes pan by identical screen pixels, zoom by identical
 *   multipliers, align dead-center on the castle at `(0, 0)`, and form an exact bijection (zero drift).
 */
export function projectCamera(
  src: CameraState,
  srcDefaultZoom: number,
  dstDefaultZoom: number,
  sameN: boolean,
): CameraState {
  if (sameN) return { x: src.x, z: src.z, zoom: src.zoom, defaultZoom: dstDefaultZoom };
  const sDef = srcDefaultZoom > 0 ? srcDefaultZoom : Math.max(1, src.zoom);
  const dDef = dstDefaultZoom > 0 ? dstDefaultZoom : sDef;
  const ratio = dDef / sDef;
  return {
    x: src.x / ratio,
    z: src.z / ratio,
    zoom: src.zoom * ratio,
    defaultZoom: dDef,
  };
}

/**
 * Imperative synchronous bidirectional Camera Lock controller for Split View.
 * Runs synchronously on pointer drag, wheel zoom, keyboard pan/zoom, and reset with a re-entrancy guard:
 * zero React state lag, zero dropped pointermove events, zero feedback loops, and zero drift.
 */
export class CameraLockController implements CameraLockBridge {
  private panes: { a: CameraEndpoint | null; b: CameraEndpoint | null } = { a: null, b: null };
  private locked = true;
  private sameN = false;
  private syncing = false;
  private lastUserSide: "a" | "b" | null = null;

  configure(locked: boolean, sameN: boolean) {
    const turningOn = !this.locked && locked;
    const sameNChanged = this.sameN !== sameN;
    this.locked = locked;
    this.sameN = sameN;
    if (turningOn || (locked && sameNChanged && this.panes.a && this.panes.b)) {
      this.alignCastle();
    }
  }

  attach(side: "a" | "b", endpoint: CameraEndpoint | null) {
    this.panes[side] = endpoint;
    if (!endpoint && this.lastUserSide === side) this.lastUserSide = null;
  }

  /** Called when a pane finishes its initial layout fit (`setStatic`). */
  onPaneReady(side: "a" | "b") {
    if (!this.locked || this.syncing) return;
    const otherSide = side === "a" ? "b" : "a";
    const me = this.panes[side], peer = this.panes[otherSide];
    if (!me || !peer) return;
    if (this.lastUserSide === otherSide) {
      this.syncFrom(otherSide, peer.getState());
    } else {
      this.alignCastle();
    }
  }

  /** Called synchronously on every user pan, wheel zoom, or keyboard camera move in pane `side`. */
  onUserMove(side: "a" | "b", state: CameraState) {
    if (this.syncing) return;
    this.lastUserSide = side;
    if (!this.locked) return;
    this.syncFrom(side, state);
  }

  /** Called when the user clicks Reset View / Fit Both while locked. */
  onUserReset() {
    if (this.syncing) return;
    this.lastUserSide = null;
    this.alignCastle();
  }

  /** Immediately align both panes cleanly around the castle `(0, 0)` at their natural fitted zooms. */
  alignCastle() {
    if (this.syncing) return;
    const a = this.panes.a, b = this.panes.b;
    this.syncing = true;
    try {
      if (a) a.reset();
      if (b) b.reset();
      if (a && b) {
        const sA = a.getState(), sB = b.getState();
        const defA = sA.defaultZoom && sA.defaultZoom > 0 ? sA.defaultZoom : sA.zoom;
        const defB = sB.defaultZoom && sB.defaultZoom > 0 ? sB.defaultZoom : sB.zoom;
        if (this.sameN) {
          const z = Math.min(defA, defB);
          a.setState({ x: 0, z: 0, zoom: z, defaultZoom: defA });
          b.setState({ x: 0, z: 0, zoom: z, defaultZoom: defB });
        } else {
          a.setState({ x: 0, z: 0, zoom: defA, defaultZoom: defA });
          b.setState({ x: 0, z: 0, zoom: defB, defaultZoom: defB });
        }
      }
    } finally {
      this.syncing = false;
    }
  }

  private syncFrom(side: "a" | "b", srcState: CameraState) {
    const otherSide = side === "a" ? "b" : "a";
    const peer = this.panes[otherSide];
    if (!peer) return;
    const peerState = peer.getState();
    const srcDef = srcState.defaultZoom && srcState.defaultZoom > 0 ? srcState.defaultZoom : srcState.zoom;
    const dstDef = peerState.defaultZoom && peerState.defaultZoom > 0 ? peerState.defaultZoom : peerState.zoom;
    const projected = projectCamera(srcState, srcDef, dstDef, this.sameN);
    this.syncing = true;
    try {
      peer.setState(projected);
    } finally {
      this.syncing = false;
    }
  }
}

/** Pure side-by-side comparison metrics at a shared timeline day (truthful over exported facts only). */
export function compareMetrics(
  runA: Run,
  dataA: RunData | null,
  runB: Run,
  dataB: RunData | null,
  day: number,
): CompareMetrics {
  const dayA = Math.min(Math.max(0, day), runA.manifest.committed_days);
  const dayB = Math.min(Math.max(0, day), runB.manifest.committed_days);
  const nA = Math.max(1, runA.manifest.n || runA.manifest.seats.length);
  const nB = Math.max(1, runB.manifest.n || runB.manifest.seats.length);

  const wealthAt = (run: Run, data: RunData | null, d: number) =>
    run.summary.find((s) => s.day === d)?.wealth ?? data?.snaps[d]?.wealth ?? 0;

  const wakesThrough = (data: RunData | null, d: number) => {
    if (!data) return 0;
    let total = 0;
    for (let i = 1; i <= Math.min(d, data.summary.totals.length - 1); i++) total += data.summary.totals[i]?.awake ?? 0;
    return total;
  };

  const firingsThrough = (data: RunData | null, d: number) => {
    if (!data) return 0;
    let total = 0;
    for (let i = 1; i <= Math.min(d, data.summary.firings.length - 1); i++) {
      for (const f of data.summary.firings[i] ?? []) if (f.outcome !== "refused") total++;
    }
    return total;
  };

  const crossReadsOn = (data: RunData | null, d: number) => {
    if (!data || d < 1) return 0;
    const reads = data.summary.programs?.reads[d] ?? [];
    return reads.filter((r) => r.owner !== r.reader).length;
  };

  const wealthA = wealthAt(runA, dataA, dayA);
  const wealthB = wealthAt(runB, dataB, dayB);

  return {
    dayA,
    dayB,
    nA,
    nB,
    wealthA,
    wealthB,
    perAgentA: wealthA / nA,
    perAgentB: wealthB / nB,
    wakesA: wakesThrough(dataA, dayA),
    wakesB: wakesThrough(dataB, dayB),
    firingsA: firingsThrough(dataA, dayA),
    firingsB: firingsThrough(dataB, dayB),
    crossReadsA: crossReadsOn(dataA, dayA),
    crossReadsB: crossReadsOn(dataB, dayB),
    differentN: runA.manifest.n !== runB.manifest.n,
    differentSeed: String(runA.manifest.seed) !== String(runB.manifest.seed),
  };
}

const fmt = (n: number) => Math.round(n).toLocaleString("en-US");

function pctLead(a: number, b: number): string {
  if (a === b) return "=";
  if (b === 0) return a > 0 ? "A leads" : "B leads";
  const pct = ((a - b) / Math.abs(b)) * 100;
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(0)}%`;
}

export function SplitView({
  run,
  data,
  runs,
  base,
  day,
  clock,
  setClock,
  playing,
  speed,
  onDayDone,
  clockBus,
}: {
  run: Run;
  data: RunData | null;
  runs: RunEntry[];
  base?: string;
  day: number;
  clock: number;
  setClock: (c: number) => void;
  playing: boolean;
  speed: number;
  onDayDone: () => void;
  clockBus?: ClockBus | null;
}) {
  const [mode, setMode] = useState<SplitMode>(runs.length >= 2 ? "compare" : "dual");
  const [baseA, setBaseA] = useState<string>(base ?? runs[0]?.base ?? "");
  const [baseB, setBaseB] = useState<string>(() => {
    const other = runs.find((r) => r.base !== (base ?? ""));
    return other?.base ?? base ?? runs[0]?.base ?? "";
  });
  const [runA, setRunA] = useState<Run>(run);
  const [runB, setRunB] = useState<Run | null>(runs.length < 2 ? run : null);
  const [dataA, setDataA] = useState<RunData | null>(data);
  const [dataB, setDataB] = useState<RunData | null>(runs.length < 2 ? data : null);
  const [errA, setErrA] = useState<string | null>(null);
  const [errB, setErrB] = useState<string | null>(null);
  const [lockCam, setLockCam] = useState(true);
  const cameraLockRef = useRef<CameraLockController | null>(null);
  if (!cameraLockRef.current) cameraLockRef.current = new CameraLockController();
  const cameraLock = cameraLockRef.current;

  useEffect(() => {
    if (!baseA || baseA === base) {
      setRunA(run);
      setDataA(data);
      setErrA(null);
      return;
    }
    let live = true;
    setErrA(null);
    openCachedRun(baseA).then(
      (r) => {
        if (!live) return;
        setRunA(r);
        loadAll(r).then((d) => live && setDataA(d), () => undefined);
      },
      (err: unknown) => { if (live) setErrA(`Could not load Run A: ${String(err)}`); },
    );
    return () => { live = false; };
  }, [baseA, base, run, data]);

  useEffect(() => {
    if (mode !== "compare") return;
    if (!baseB || baseB === base) {
      setRunB(run);
      setDataB(data);
      setErrB(null);
      return;
    }
    let live = true;
    setErrB(null);
    openCachedRun(baseB).then(
      (r) => {
        if (!live) return;
        setRunB(r);
        loadAll(r).then((d) => live && setDataB(d), () => undefined);
      },
      (err: unknown) => { if (live) setErrB(`Could not load Run B: ${String(err)}`); },
    );
    return () => { live = false; };
  }, [mode, baseB, base, run, data]);

  const metrics = useMemo(
    () => (mode === "compare" && runB ? compareMetrics(runA, dataA, runB, dataB, day) : null),
    [mode, runA, dataA, runB, dataB, day],
  );

  const sameN = !!runB && runA.manifest.n === runB.manifest.n;
  useEffect(() => {
    cameraLock.configure(lockCam, sameN);
  }, [cameraLock, lockCam, sameN]);

  const dayA = Math.min(day, runA.manifest.committed_days);
  const dayB = runB ? Math.min(day, runB.manifest.committed_days) : day;
  const nameOf = (b: string, r: Run | null) => runs.find((x) => x.base === b)?.name ?? r?.manifest.run_id ?? b;

  return (
    <div class="split-view">
      <div class="split-bar">
        <div class="split-mode" role="group" aria-label="Split mode">
          <button type="button" aria-pressed={mode === "compare"} onClick={() => setMode("compare")}>Compare Runs</button>
          <button type="button" aria-pressed={mode === "dual"} onClick={() => setMode("dual")}>Dual-Lens (City + Network)</button>
        </div>

        {mode === "compare" && (
          <div class="split-pickers">
            <label>
              <span class="split-tag a">A</span>
              <select value={baseA} onChange={(e) => setBaseA((e.currentTarget as HTMLSelectElement).value)} aria-label="Run A">
                {runs.length === 0 && <option value={base ?? ""}>{run.manifest.run_id}</option>}
                {runs.map((r) => <option value={r.base}>{r.name} ({r.days}d)</option>)}
              </select>
            </label>
            <label>
              <span class="split-tag b">B</span>
              <select value={baseB} onChange={(e) => setBaseB((e.currentTarget as HTMLSelectElement).value)} aria-label="Run B">
                {runs.length === 0 && <option value={base ?? ""}>{run.manifest.run_id}</option>}
                {runs.map((r) => <option value={r.base}>{r.name} ({r.days}d)</option>)}
              </select>
            </label>
            <button type="button" class={`split-lock${lockCam ? " on" : ""}`} aria-pressed={lockCam}
              onClick={() => setLockCam(!lockCam)} title="Pan and zoom both cities in synchronous lockstep around the castle">
              {lockCam ? "Camera Locked" : "Lock Camera"}
            </button>
            <button type="button" class="split-lock" onClick={() => cameraLock.onUserReset()} title="Align and fit both cities around the castle">
              Fit Both
            </button>
            {metrics?.differentN && (
              <span class="split-chip-warn" title={`Run A has N=${metrics.nA}, Run B has N=${metrics.nB}`}>
                different N ({metrics.nA} vs {metrics.nB})
              </span>
            )}
            {metrics?.differentSeed && (
              <span class="split-chip-warn" title={`Seed A: ${runA.manifest.seed} · Seed B: ${runB?.manifest.seed}`}>
                different seed
              </span>
            )}
          </div>
        )}
      </div>

      {mode === "compare" && metrics && (
        <div class="split-compare-strip" aria-label="Run comparison metrics">
          <div class="sc-metric">
            <span class="sc-lbl">Wealth</span>
            <span class="sc-vals">
              <b class="a">{fmt(metrics.wealthA)}</b>
              <span class="vs">vs</span>
              <b class="b">{fmt(metrics.wealthB)}</b>
              <em class={metrics.wealthA >= metrics.wealthB ? "lead-a" : "lead-b"}>{pctLead(metrics.wealthA, metrics.wealthB)}</em>
            </span>
          </div>
          <div class="sc-metric">
            <span class="sc-lbl">Per-Agent</span>
            <span class="sc-vals">
              <b class="a">{fmt(metrics.perAgentA)}</b>
              <span class="vs">vs</span>
              <b class="b">{fmt(metrics.perAgentB)}</b>
            </span>
          </div>
          <div class="sc-metric">
            <span class="sc-lbl">Wakes</span>
            <span class="sc-vals">
              <b class="a">{fmt(metrics.wakesA)}</b>
              <span class="vs">vs</span>
              <b class="b">{fmt(metrics.wakesB)}</b>
            </span>
          </div>
          <div class="sc-metric">
            <span class="sc-lbl">Policy Firings</span>
            <span class="sc-vals">
              <b class="a">{fmt(metrics.firingsA)}</b>
              <span class="vs">vs</span>
              <b class="b">{fmt(metrics.firingsB)}</b>
            </span>
          </div>
          <div class="sc-metric">
            <span class="sc-lbl">Cross-Agent Reads</span>
            <span class="sc-vals">
              <b class="a">{fmt(metrics.crossReadsA)}</b>
              <span class="vs">vs</span>
              <b class="b">{fmt(metrics.crossReadsB)}</b>
            </span>
          </div>
        </div>
      )}

      <div class="split-panes">
        {mode === "dual" ? (
          <>
            <div class="split-pane">
              <div class="split-pane-tag">City · Day {day}</div>
              <CityView run={run} data={data} day={day} clock={clock} setClock={setClock} playing={playing}
                speed={speed} onDayDone={onDayDone} clockBus={clockBus} compact />
            </div>
            <div class="split-pane">
              <div class="split-pane-tag">Network · Day {day}</div>
              <LiveNetwork run={run} data={data} day={day} compact />
            </div>
          </>
        ) : (
          <>
            <div class="split-pane">
              <div class="split-pane-tag a">A · {nameOf(baseA, runA)} · Day {dayA}</div>
              {errA ? <p class="city-message">{errA}</p> : (
                <CityView run={runA} data={dataA} day={dayA} clock={clock} setClock={setClock} playing={playing}
                  speed={speed} onDayDone={onDayDone} driveClock={true} clockBus={clockBus}
                  cameraLock={cameraLock} cameraSide="a" compact />
              )}
            </div>
            <div class="split-pane">
              <div class="split-pane-tag b">B · {nameOf(baseB, runB)} · Day {dayB}</div>
              {errB ? <p class="city-message">{errB}</p>
                : !runB ? <div class="sn-empty">Loading Run B…</div> : (
                  <CityView run={runB} data={dataB} day={dayB} clock={clock} setClock={setClock} playing={playing}
                    speed={speed} onDayDone={() => undefined} driveClock={false} clockBus={clockBus}
                    cameraLock={cameraLock} cameraSide="b" compact />
                )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
