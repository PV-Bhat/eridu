import { useEffect, useMemo, useState } from "preact/hooks";
import type { ObserverEvent } from "../events.gen";
import { openCachedRun } from "../load";
import type { AutoSnapshot, MachinePolicy, Snapshot } from "../types";
import { resolvePublicUrl } from "./run-adapter";
import { Button, Empty, Separator, ToggleGroup, ToggleGroupItem, cn } from "./ui/primitives";
import "./wake-trace.css";

export interface AgentWakeTraceCompute {
  opening: number;
  grant: number;
  spent: number;
  saved: number;
  sent: number;
  received: number;
  bonus: number;
  closing: number;
  effort: string;
}

export interface AgentWakeTraceSignalRead {
  ref: string;
  name?: string;
  mode?: string;
  valueText: string;
}

export interface AgentWakeTracePolicySource {
  policyId: string;
  name?: string;
  version?: number;
  triggerText: string;
  branchLabel: "do" | "else";
  branchSteps: string[];
  importedFrom?: string;
  importBroken?: boolean;
  importError?: string;
}

export interface AgentWakeTraceStep {
  kind: "manual_action" | "policy_fired" | "refusal" | "sleep_change" | "reply_invalid";
  order: number;
  phase: string;
  label: string;
  outcome: "applied" | "partial" | "refused" | "info";
  detail?: string;
  reason?: string;
  branch?: string;
  policyId?: string;
  failedStep?: number | null;
  stepsOk?: number;
  stepsTotal?: number;
  evalNodes?: number;
  loopPasses?: number;
  allowanceLeft?: number;
  reads?: AgentWakeTraceSignalRead[];
  policySource?: AgentWakeTracePolicySource;
}

export interface SeatAnomalyIndex {
  refusalDays: number[];
  sleepDays: number[];
  peakNodesDay: number | null;
  peakNodesValue: number;
  scannedDays: number;
  totalDays: number;
}

export interface AgentWakeTrace {
  seat: string;
  day: number;
  awake: boolean;
  wakeCause: string;
  effort: string;
  sleepUntil: string | null;
  compute: AgentWakeTraceCompute | null;
  manualCount: number;
  policyCount: number;
  refusalCount: number;
  totalEvalNodes: number;
  totalLoopPasses: number;
  steps: AgentWakeTraceStep[];
}

function sumLoopPasses(loops: unknown): number {
  if (!Array.isArray(loops)) return 0;
  let total = 0;
  for (const item of loops) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const passes = Number(rec.passes ?? rec.iterations ?? rec.count ?? 0);
    if (Number.isFinite(passes) && passes > 0) total += passes;
  }
  return total;
}

function formatCompactExpr(val: unknown, maxLen = 180): string {
  if (val === null || val === undefined) return "—";
  if (typeof val === "string") return val.length > maxLen ? `${val.slice(0, maxLen - 1)}…` : val;
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  try {
    const raw = JSON.stringify(val);
    return raw.length > maxLen ? `${raw.slice(0, maxLen - 1)}…` : raw;
  } catch {
    return String(val);
  }
}

/** Pretty-print E-10 AST objects or JSON strings with clean 2-space indentation for human-readable inspection. */
function formatPrettyE10(val: unknown, maxLen = 1800): string {
  if (val === null || val === undefined) return "—";
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  if (typeof val === "string") {
    const trimmed = val.trim();
    if ((trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
      try {
        const parsed: unknown = JSON.parse(trimmed);
        const pretty = JSON.stringify(parsed, null, 2);
        return pretty.length > maxLen ? `${pretty.slice(0, maxLen - 1)}\n…` : pretty;
      } catch {
        // Not valid JSON; render raw string cleanly
      }
    }
    return val.length > maxLen ? `${val.slice(0, maxLen - 1)}…` : val;
  }
  try {
    const pretty = JSON.stringify(val, null, 2);
    return pretty.length > maxLen ? `${pretty.slice(0, maxLen - 1)}\n…` : pretty;
  } catch {
    return String(val);
  }
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      class={cn("wt-chevron", open && "is-open")}
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      aria-hidden="true"
    >
      <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

function extractSignalReads(
  rawReads: unknown,
  auto: AutoSnapshot | undefined,
): AgentWakeTraceSignalRead[] | undefined {
  if (!Array.isArray(rawReads) || rawReads.length === 0) return undefined;
  const sigMap = auto?.machine?.signals;
  const resolveSigName = (ref: string): string | undefined => {
    if (!sigMap) return undefined;
    const direct = sigMap[ref];
    if (direct?.name) return direct.name;
    const shortRef = ref.includes("/") ? ref.slice(ref.lastIndexOf("/") + 1) : ref;
    const byShort = sigMap[shortRef];
    if (byShort?.name) return byShort.name;
    for (const sig of Object.values(sigMap)) {
      if (sig && (sig.id === ref || sig.id === shortRef) && sig.name) return sig.name;
    }
    return undefined;
  };

  const out: AgentWakeTraceSignalRead[] = [];
  const seen = new Set<string>();
  for (const item of rawReads) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const ref = String(rec.ref ?? rec.signal ?? rec.id ?? "").trim();
    if (!ref) continue;
    const mode = rec.mode ? String(rec.mode) : undefined;
    const valueText = formatCompactExpr(rec.value, 48);
    const dedupeKey = `${ref}|${mode ?? ""}|${valueText}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    out.push({
      ref,
      name: resolveSigName(ref),
      mode,
      valueText,
    });
    if (out.length >= 12) break;
  }
  return out.length > 0 ? out : undefined;
}

function resolvePolicySource(
  auto: AutoSnapshot | undefined,
  policyId: string,
  policyName: string | undefined,
  branch: string | undefined,
): AgentWakeTracePolicySource | undefined {
  if (!auto) return undefined;
  const shortId = policyId.includes("/") ? policyId.slice(policyId.lastIndexOf("/") + 1) : policyId;
  const branchLabel: "do" | "else" = branch === "else" ? "else" : "do";

  const machPolicies = auto.machine?.policies;
  if (machPolicies && typeof machPolicies === "object") {
    let found: MachinePolicy | undefined = machPolicies[policyId] ?? machPolicies[shortId];
    if (!found) {
      for (const p of Object.values(machPolicies)) {
        if (!p) continue;
        if (p.id === policyId || p.id === shortId || (policyName && p.name === policyName)) {
          found = p;
          break;
        }
      }
    }
    if (found) {
      const rawSteps = branchLabel === "else" ? found.else : found.do;
      const stepsArr = Array.isArray(rawSteps) ? rawSteps.map((s) => formatPrettyE10(s, 1600)) : [];
      return {
        policyId: found.id || policyId,
        name: found.name || policyName,
        version: typeof found.version === "number" ? found.version : undefined,
        triggerText: formatPrettyE10(found.when, 1600),
        branchLabel,
        branchSteps: stepsArr,
        importedFrom: found.import ? String(found.import) : undefined,
        importBroken: Boolean(found.import_broken),
        importError: found.import_error ? String(found.import_error) : undefined,
      };
    }
  }

  if (Array.isArray(auto.policies) && auto.policies.length > 0) {
    const legacy = auto.policies.find((p) => p && (p.id === policyId || p.id === shortId));
    if (legacy) {
      return {
        policyId: legacy.id || policyId,
        name: policyName,
        triggerText: legacy.trigger ? `${legacy.trigger}: ${formatPrettyE10(legacy.when, 1200)}` : formatPrettyE10(legacy.when, 1200),
        branchLabel: "do",
        branchSteps: [formatPrettyE10(legacy.do, 1600)],
      };
    }
  }
  return undefined;
}

/** Pure helper returning the closest anomaly day strictly before or after `currentDay` from a sorted day list. */
export function findNextAnomalyDay(
  days: readonly number[],
  currentDay: number,
  direction: "prev" | "next",
): number | null {
  if (!Array.isArray(days) || days.length === 0) return null;
  if (direction === "prev") {
    for (let i = days.length - 1; i >= 0; i--) {
      if (days[i]! < currentDay) return days[i]!;
    }
    return null;
  }
  for (let i = 0; i < days.length; i++) {
    if (days[i]! > currentDay) return days[i]!;
  }
  return null;
}

const seatAnomalyCache = new Map<string, SeatAnomalyIndex>();

/**
 * Pure UK AISI Inspect-View wake forensics extractor for one seat on one day.
 * Operates strictly on public `ObserverEvent[]` + `Snapshot` (zero private leakage).
 */
export function extractAgentWakeTrace(
  events: readonly ObserverEvent[] | null | undefined,
  snapshot: Snapshot | null | undefined,
  seat: string,
  dayOverride?: number,
): AgentWakeTrace {
  const seatSnap = snapshot?.seats?.[seat];
  const auto = seatSnap?.auto;
  const day = dayOverride ?? snapshot?.day ?? 1;

  let awake = auto ? Boolean(auto.awake) : true;
  let wakeCause = awake ? "scheduled" : "sleeping";
  let effort = typeof auto?.effort === "string" && auto.effort ? auto.effort : "medium";
  let sleepUntil: string | null =
    auto?.sleep && auto.sleep.until !== undefined && auto.sleep.until !== null
      ? String(auto.sleep.until)
      : null;
  let compute: AgentWakeTraceCompute | null = null;

  const steps: AgentWakeTraceStep[] = [];
  let manualCount = 0;
  let policyCount = 0;
  let refusalCount = 0;
  let totalEvalNodes = 0;
  let totalLoopPasses = 0;
  let seq = 0;

  if (Array.isArray(events)) {
    for (const ev of events) {
      if (!ev || ev.seat !== seat) continue;
      const phase = ev.phase ?? "";
      switch (ev.type) {
        case "wake_gate": {
          awake = Boolean(ev.data?.woke);
          if (ev.data?.cause) wakeCause = String(ev.data.cause);
          break;
        }
        case "sleep_changed": {
          const isAsleep = Boolean(ev.data?.asleep);
          const until = ev.data?.until ? String(ev.data.until) : null;
          if (isAsleep && until) sleepUntil = until;
          steps.push({
            kind: "sleep_change",
            order: ++seq,
            phase,
            label: isAsleep ? `Scheduled sleep → ${until ?? "rule"}` : "Sleep cleared",
            outcome: "info",
          });
          break;
        }
        case "compute_changed": {
          const d = ev.data;
          if (d) {
            if (d.effort) effort = String(d.effort);
            compute = {
              opening: Number(d.opening ?? 0),
              grant: Number(d.grant ?? 0),
              spent: Number(d.spent ?? 0),
              saved: Number(d.saved ?? 0),
              sent: Number(d.sent ?? 0),
              received: Number(d.received ?? 0),
              bonus: Number(d.bonus ?? 0),
              closing: Number(d.closing ?? 0),
              effort: String(d.effort || effort),
            };
          }
          break;
        }
        case "action_applied": {
          manualCount++;
          steps.push({
            kind: "manual_action",
            order: ++seq,
            phase,
            label: String(ev.data?.action ?? "action"),
            outcome: "applied",
            detail: ev.data?.result ? String(ev.data.result) : undefined,
          });
          break;
        }
        case "action_refused": {
          refusalCount++;
          steps.push({
            kind: "refusal",
            order: ++seq,
            phase,
            label: String(ev.data?.action ?? "action"),
            outcome: "refused",
            reason: String(ev.data?.reason ?? "refused"),
            detail: ev.data?.charged ? "charged 1 action slot" : "uncharged",
          });
          break;
        }
        case "reply_invalid": {
          refusalCount++;
          steps.push({
            kind: "reply_invalid",
            order: ++seq,
            phase,
            label: "Unparseable reply",
            outcome: "refused",
            reason: "Reply failed strict JSON schema validation",
          });
          break;
        }
        case "policy_fired": {
          const d = ev.data;
          if (!d) break;
          policyCount++;
          const outcome = d.outcome ?? "applied";
          if (outcome === "refused") refusalCount++;
          const nodes = Number(d.eval_nodes ?? 0);
          const loopPasses = sumLoopPasses(d.loops);
          if (Number.isFinite(nodes) && nodes > 0) totalEvalNodes += nodes;
          totalLoopPasses += loopPasses;
          const policyId = String(d.policy ?? "policy");
          const failedStep = typeof d.failed_step === "number" ? d.failed_step : null;
          const reads = extractSignalReads(d.reads, auto);
          const policySource = resolvePolicySource(auto, policyId, d.name, d.branch);
          steps.push({
            kind: "policy_fired",
            order: ++seq,
            phase,
            label: d.name ? `${d.name} (${policyId})` : policyId,
            outcome,
            detail: d.do ? String(d.do) : undefined,
            reason: d.reason ? String(d.reason) : undefined,
            branch: d.branch ? String(d.branch) : undefined,
            policyId,
            failedStep,
            stepsOk: typeof d.steps_ok === "number" ? d.steps_ok : undefined,
            stepsTotal: typeof d.steps_total === "number" ? d.steps_total : undefined,
            evalNodes: nodes > 0 ? nodes : undefined,
            loopPasses: loopPasses > 0 ? loopPasses : undefined,
            allowanceLeft: typeof d.allowance_left === "number" ? d.allowance_left : undefined,
            reads,
            policySource,
          });
          break;
        }
        default:
          break;
      }
    }
  }

  if (totalEvalNodes === 0 && typeof auto?.machine?.nodes_used === "number" && auto.machine.nodes_used > 0) {
    totalEvalNodes = auto.machine.nodes_used;
  }

  if (!compute && auto && typeof auto.balance === "number") {
    compute = {
      opening: auto.balance,
      grant: 0,
      spent: 0,
      saved: 0,
      sent: 0,
      received: 0,
      bonus: typeof auto.bonus === "number" ? auto.bonus : 0,
      closing: auto.balance,
      effort,
    };
  }

  return {
    seat,
    day,
    awake,
    wakeCause,
    effort,
    sleepUntil,
    compute,
    manualCount,
    policyCount,
    refusalCount,
    totalEvalNodes,
    totalLoopPasses,
    steps,
  };
}

export interface AgentWakeTracePanelProps {
  seat: string;
  day: number;
  events?: readonly ObserverEvent[] | null;
  snapshot?: Snapshot | null;
  privateMode?: boolean;
  runBase?: string;
  totalDays?: number;
  onJumpDay?: (day: number) => void;
}

interface PrivateAttemptPayload {
  prompt?: string;
  reply?: unknown;
  receipt?: Record<string, unknown>;
}

type TraceFilter = "all" | "manual" | "policies" | "refusals";

export function AgentWakeTracePanel({
  seat,
  day,
  events,
  snapshot,
  privateMode = false,
  runBase,
  totalDays,
  onJumpDay,
}: AgentWakeTracePanelProps) {
  const [filter, setFilter] = useState<TraceFilter>("all");
  const [loadedEvents, setLoadedEvents] = useState<readonly ObserverEvent[] | null>(null);
  const [loadedSnapshot, setLoadedSnapshot] = useState<Snapshot | null>(null);
  const [loadingTrace, setLoadingTrace] = useState(false);
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});
  const [computeOpen, setComputeOpen] = useState(false);
  const [jumpsOpen, setJumpsOpen] = useState(false);
  const [anomalyIndex, setAnomalyIndex] = useState<SeatAnomalyIndex | null>(null);
  const [scanningAnomalies, setScanningAnomalies] = useState(false);

  // Opt-in private attempt inspection (strictly gated on privateMode === true + user expand click)
  const [privateOpen, setPrivateOpen] = useState(false);
  const [privateTab, setPrivateTab] = useState<"reply" | "prompt">("reply");
  const [privateLoading, setPrivateLoading] = useState(false);
  const [privateData, setPrivateData] = useState<PrivateAttemptPayload | null>(null);
  const [privateNote, setPrivateNote] = useState<string | null>(null);

  const isRealBase = Boolean(runBase && !runBase.startsWith("synthetic:") && !runBase.startsWith("cities/"));

  // Self-load public dayEvents & snapshot if caller did not pass them directly
  useEffect(() => {
    if (events !== undefined && snapshot !== undefined) {
      setLoadedEvents(null);
      setLoadedSnapshot(null);
      return;
    }
    if (!isRealBase || !runBase || day < 1) {
      setLoadedEvents(null);
      setLoadedSnapshot(null);
      return;
    }
    let cancelled = false;
    setLoadingTrace(true);
    openCachedRun(runBase)
      .then((run) => Promise.all([run.dayEvents(day).catch(() => [] as ObserverEvent[]), run.snapshot(day).catch(() => null)]))
      .then(([evs, snap]) => {
        if (cancelled) return;
        setLoadedEvents(evs);
        setLoadedSnapshot(snap);
      })
      .catch(() => {
        if (!cancelled) {
          setLoadedEvents([]);
          setLoadedSnapshot(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingTrace(false);
      });
    return () => {
      cancelled = true;
    };
  }, [events, snapshot, isRealBase, runBase, day]);

  // Reset private attempt disclosure & expanded policy drawers when seat or day changes
  useEffect(() => {
    setPrivateOpen(false);
    setPrivateData(null);
    setPrivateNote(null);
    setExpandedSteps({});
  }, [seat, day, runBase]);

  // Lazy-cached cross-day anomaly scan (Refusal days, First Sleep, Peak Nodes) across public run snapshots
  useEffect(() => {
    if (!isRealBase || !runBase || !onJumpDay) {
      setAnomalyIndex(null);
      setScanningAnomalies(false);
      return;
    }
    const horizon = typeof totalDays === "number" && totalDays > 0 ? totalDays : day;
    if (horizon < 2) {
      setAnomalyIndex(null);
      setScanningAnomalies(false);
      return;
    }
    const cacheKey = `${runBase}::${seat}::${horizon}`;
    const cached = seatAnomalyCache.get(cacheKey);
    if (cached) {
      setAnomalyIndex(cached);
      setScanningAnomalies(false);
      return;
    }
    let cancelled = false;
    setScanningAnomalies(true);
    openCachedRun(runBase)
      .then(async (run) => {
        const maxDay = Math.min(horizon, run.manifest.committed_days || horizon);
        const refusalSet = new Set<number>();
        const sleepSet = new Set<number>();
        let peakNodesDay: number | null = null;
        let peakNodesValue = 0;

        // Pass 1: lightweight snapshot scan in small batches (8 days at a time)
        const BATCH = 8;
        for (let start = 1; start <= maxDay; start += BATCH) {
          if (cancelled) return;
          const end = Math.min(maxDay, start + BATCH - 1);
          const batchDays = Array.from({ length: end - start + 1 }, (_, i) => start + i);
          const snaps = await Promise.all(batchDays.map((d) => run.snapshot(d).catch(() => null)));
          for (let i = 0; i < snaps.length; i++) {
            const snap = snaps[i];
            const d = batchDays[i]!;
            const auto = snap?.seats?.[seat]?.auto;
            if (!auto) continue;
            if (auto.awake === false) sleepSet.add(d);
            const nodes = typeof auto.machine?.nodes_used === "number" ? auto.machine.nodes_used : 0;
            if (nodes > peakNodesValue) {
              peakNodesValue = nodes;
              peakNodesDay = d;
            }
            const hist = auto.machine?.history;
            if (hist && typeof hist === "object") {
              for (const entries of Object.values(hist)) {
                if (!Array.isArray(entries)) continue;
                for (const h of entries) {
                  if (h && typeof h.day === "number" && (h.outcome === "refused" || h.outcome === "partial")) {
                    refusalSet.add(h.day);
                  }
                }
              }
            }
          }
        }

        // Pass 2: check dayEvents only on days where city-wide daily_summary recorded refusals > 0 (capped at 24 days)
        const summaryRefusalDays = (run.summary ?? [])
          .filter((r) => typeof r.day === "number" && r.day <= maxDay && (r.refusals ?? 0) > 0 && !refusalSet.has(r.day))
          .map((r) => r.day);
        const toProbe = summaryRefusalDays.slice(-24);
        for (let i = 0; i < toProbe.length; i += 4) {
          if (cancelled) return;
          const slice = toProbe.slice(i, i + 4);
          const evBatches = await Promise.all(slice.map((d) => run.dayEvents(d).catch(() => [] as ObserverEvent[])));
          for (let j = 0; j < slice.length; j++) {
            const evs = evBatches[j]!;
            const hasSeatRefusal = evs.some(
              (ev) =>
                ev &&
                ev.seat === seat &&
                (ev.type === "action_refused" ||
                  ev.type === "reply_invalid" ||
                  (ev.type === "policy_fired" && ev.data?.outcome === "refused")),
            );
            if (hasSeatRefusal) refusalSet.add(slice[j]!);
          }
        }

        if (cancelled) return;
        const result: SeatAnomalyIndex = {
          refusalDays: Array.from(refusalSet).sort((a, b) => a - b),
          sleepDays: Array.from(sleepSet).sort((a, b) => a - b),
          peakNodesDay,
          peakNodesValue,
          scannedDays: maxDay,
          totalDays: maxDay,
        };
        seatAnomalyCache.set(cacheKey, result);
        setAnomalyIndex(result);
      })
      .catch(() => {
        if (!cancelled) setAnomalyIndex(null);
      })
      .finally(() => {
        if (!cancelled) setScanningAnomalies(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isRealBase, runBase, seat, totalDays, onJumpDay]);

  // Fetch ERIDU_PRIVATE=1 attempt strictly on explicit expand click
  useEffect(() => {
    if (!privateOpen || !privateMode || !isRealBase || !runBase || day < 1) return;
    let cancelled = false;
    setPrivateLoading(true);
    setPrivateNote(null);
    const dayPad = String(day).padStart(3, "0");
    const safeSeat = encodeURIComponent(seat);
    const url = resolvePublicUrl(`/data/${runBase}/private/attempts/day-${dayPad}-try-1-${safeSeat}-1.jsonl`);
    fetch(url, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) {
          if (!cancelled) {
            setPrivateData(null);
            setPrivateNote(
              res.status === 404
                ? `No raw LLM attempt recorded for ${seat} on Day ${day} (agent slept or deterministic bot).`
                : `Private attempt unavailable (HTTP ${res.status}).`,
            );
          }
          return;
        }
        const text = await res.text();
        const firstLine = text.split(/\r?\n/).find((l) => l.trim().length > 0);
        if (!firstLine) {
          if (!cancelled) setPrivateNote("Empty private attempt file.");
          return;
        }
        const parsed = JSON.parse(firstLine) as PrivateAttemptPayload;
        if (!cancelled) setPrivateData(parsed);
      })
      .catch(() => {
        if (!cancelled) setPrivateNote("Failed to read private attempt record.");
      })
      .finally(() => {
        if (!cancelled) setPrivateLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [privateOpen, privateMode, isRealBase, runBase, day, seat]);

  const effectiveEvents = events !== undefined ? events : loadedEvents;
  const effectiveSnapshot = snapshot !== undefined ? snapshot : loadedSnapshot;

  const trace = useMemo(
    () => extractAgentWakeTrace(effectiveEvents, effectiveSnapshot, seat, day),
    [effectiveEvents, effectiveSnapshot, seat, day],
  );

  const visibleSteps = useMemo(() => {
    if (filter === "all") return trace.steps;
    if (filter === "manual") return trace.steps.filter((s) => s.kind === "manual_action");
    if (filter === "policies") return trace.steps.filter((s) => s.kind === "policy_fired");
    return trace.steps.filter((s) => s.outcome === "refused");
  }, [trace.steps, filter]);

  const effectiveRefusalDays = useMemo(() => {
    const set = new Set<number>(anomalyIndex?.refusalDays ?? []);
    if (trace.refusalCount > 0) set.add(day);
    return Array.from(set).sort((a, b) => a - b);
  }, [anomalyIndex, trace.refusalCount, day]);

  const prevRefusalDay = useMemo(() => findNextAnomalyDay(effectiveRefusalDays, day, "prev"), [effectiveRefusalDays, day]);
  const nextRefusalDay = useMemo(() => findNextAnomalyDay(effectiveRefusalDays, day, "next"), [effectiveRefusalDays, day]);
  const firstSleepDay = anomalyIndex && anomalyIndex.sleepDays.length > 0 ? anomalyIndex.sleepDays[0]! : null;
  const peakNodesDay = anomalyIndex?.peakNodesDay ?? null;

  const effortWord = trace.effort
    ? `${trace.effort.charAt(0).toUpperCase()}${trace.effort.slice(1).toLowerCase()} effort`
    : "Medium effort";
  const hasJumps = Boolean(onJumpDay && isRealBase);

  return (
    <div class="wt-root" data-testid="agent-wake-trace">
      {/* Line 1: Day + effort on left · Compute & Jumps collapsible disclosures on right */}
      <div class="wt-summary-line">
        <div class="wt-summary-left">
          <span class="wt-day-inline">
            {onJumpDay ? (
              <>
                <button
                  type="button"
                  class="wt-day-step"
                  disabled={day <= 1}
                  onClick={() => onJumpDay(Math.max(1, day - 1))}
                  title="Previous day trace"
                  aria-label="Previous day trace"
                >
                  ‹
                </button>
                <strong class="wt-day-num">Day {day}</strong>
                <button
                  type="button"
                  class="wt-day-step"
                  disabled={typeof totalDays === "number" && day >= totalDays}
                  onClick={() => onJumpDay(typeof totalDays === "number" ? Math.min(totalDays, day + 1) : day + 1)}
                  title="Next day trace"
                  aria-label="Next day trace"
                >
                  ›
                </button>
              </>
            ) : (
              <strong class="wt-day-num">Day {day}</strong>
            )}
          </span>
          <span class="wt-sep-dot" aria-hidden="true">·</span>
          <span
            class="wt-summary-item"
            title={
              trace.awake
                ? `Wake trigger: ${trace.wakeCause}`
                : trace.sleepUntil
                  ? `Sleeping until ${trace.sleepUntil}`
                  : "Sleeping (autonomous policies active)"
            }
          >
            {trace.awake ? effortWord : trace.sleepUntil ? `Asleep until ${trace.sleepUntil}` : "Asleep"}
          </span>
        </div>

        <div class="wt-disclosures">
          {trace.compute && (
            <button
              type="button"
              class="ui-collapsible-trigger wt-disclosure-btn"
              aria-expanded={computeOpen}
              onClick={() => setComputeOpen((v) => !v)}
              title="Toggle compute ledger & E-10 node telemetry"
            >
              <span>Compute</span>
              <span class="wt-mono">{trace.compute.closing} cr</span>
              <ChevronIcon open={computeOpen} />
            </button>
          )}
          {hasJumps && (
            <button
              type="button"
              class="ui-collapsible-trigger wt-disclosure-btn"
              aria-expanded={jumpsOpen}
              onClick={() => setJumpsOpen((v) => !v)}
              title="Jump to refusal, sleep, or peak E-10 node days"
            >
              <span>Jumps</span>
              <ChevronIcon open={jumpsOpen} />
            </button>
          )}
        </div>
      </div>

      {/* Line 2: Full-width shadcn ToggleGroup carrying canonical counts */}
      <div class="wt-utility-bar">
        <ToggleGroup label="Filter trace steps" className="wt-filter-group">
          <ToggleGroupItem pressed={filter === "all"} onClick={() => setFilter("all")}>
            <span>All</span>
            <span class="wt-filter-count wt-mono">{trace.steps.length}</span>
          </ToggleGroupItem>
          <ToggleGroupItem pressed={filter === "manual"} onClick={() => setFilter("manual")}>
            <span>Manual</span>
            <span class="wt-filter-count wt-mono">{trace.manualCount}</span>
          </ToggleGroupItem>
          <ToggleGroupItem pressed={filter === "policies"} onClick={() => setFilter("policies")}>
            <span>Policies</span>
            <span class="wt-filter-count wt-mono">{trace.policyCount}</span>
          </ToggleGroupItem>
          <ToggleGroupItem
            pressed={filter === "refusals"}
            onClick={() => setFilter("refusals")}
            className={trace.refusalCount > 0 ? "is-has-refusals" : undefined}
          >
            <span>Refusals</span>
            <span class="wt-filter-count wt-mono">{trace.refusalCount}</span>
          </ToggleGroupItem>
        </ToggleGroup>
      </div>

      {/* Collapsible Disclosure 1: Hairline Compute Ledger */}
      {computeOpen && trace.compute && (
        <div class="wt-disclosure-panel" data-testid="wake-trace-compute-panel">
          <div class="wt-ledger-row">
            <span class="wt-field-label">Compute</span>
            <span class="wt-ledger-flow wt-mono">
              Open <strong>{trace.compute.opening}</strong>
              <span>→</span>
              <span>+{trace.compute.grant} grant</span>
              {trace.compute.received > 0 && <span>+{trace.compute.received} recv</span>}
              {trace.compute.bonus > 0 && <span>+{trace.compute.bonus} bonus</span>}
              {trace.compute.sent > 0 && <span>−{trace.compute.sent} sent</span>}
              <span>−{trace.compute.spent} spent</span>
              <span>→</span>
              <strong class="wt-ledger-closing">{trace.compute.closing} cr</strong>
            </span>
          </div>
          {(trace.totalLoopPasses > 0 || trace.totalEvalNodes > 0 || trace.wakeCause) && (
            <div class="wt-ledger-sub wt-mono">
              {trace.awake ? `Trigger: ${trace.wakeCause}` : trace.sleepUntil ? `Sleep until ${trace.sleepUntil}` : "Sleeping"}
              {(trace.totalLoopPasses > 0 || trace.totalEvalNodes > 0) && (
                <span>
                  {" "}· {trace.totalLoopPasses} loops · {trace.totalEvalNodes} nodes
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Collapsible Disclosure 2: Hairline Cross-Day Anomaly Jumps */}
      {jumpsOpen && hasJumps && (
        <div class="wt-disclosure-panel wt-jumps-panel" data-testid="wake-trace-anomaly-bar">
          <Button
            variant="outline"
            size="xs"
            className={cn("wt-jump-btn", prevRefusalDay !== null && "is-refusal")}
            disabled={prevRefusalDay === null}
            onClick={() => prevRefusalDay !== null && onJumpDay?.(prevRefusalDay)}
            title={prevRefusalDay !== null ? `Jump to previous refusal day (D${prevRefusalDay})` : "No earlier refusal day"}
          >
            ‹ Refusal{prevRefusalDay !== null ? ` D${prevRefusalDay}` : ""}
          </Button>
          <Button
            variant="outline"
            size="xs"
            className={cn("wt-jump-btn", nextRefusalDay !== null && "is-refusal")}
            disabled={nextRefusalDay === null}
            onClick={() => nextRefusalDay !== null && onJumpDay?.(nextRefusalDay)}
            title={nextRefusalDay !== null ? `Jump to next refusal day (D${nextRefusalDay})` : "No later refusal day"}
          >
            Refusal{nextRefusalDay !== null ? ` D${nextRefusalDay}` : ""} ›
          </Button>
          <Button
            variant="outline"
            size="xs"
            className="wt-jump-btn"
            disabled={firstSleepDay === null || firstSleepDay === day}
            onClick={() => firstSleepDay !== null && onJumpDay?.(firstSleepDay)}
            title={firstSleepDay !== null ? `Jump to first sleep day (D${firstSleepDay})` : "Agent stayed awake across scanned days"}
          >
            {firstSleepDay !== null ? `First Sleep D${firstSleepDay}` : scanningAnomalies ? "Scanning…" : "No Sleep"}
          </Button>
          <Button
            variant="outline"
            size="xs"
            className="wt-jump-btn"
            disabled={peakNodesDay === null || peakNodesDay === day}
            onClick={() => peakNodesDay !== null && onJumpDay?.(peakNodesDay)}
            title={
              peakNodesDay !== null
                ? `Jump to peak E-10 eval nodes day (D${peakNodesDay}, ${anomalyIndex?.peakNodesValue ?? 0} nodes)`
                : "No E-10 node telemetry recorded"
            }
          >
            {peakNodesDay !== null ? `Peak Nodes D${peakNodesDay}` : "Peak Nodes —"}
          </Button>
        </div>
      )}

      <Separator />

      {/* Immediate Above-the-Fold Hairline Chronological Trace */}
      <div class="wt-trace-list" role="list">
        {loadingTrace ? (
          <Empty title={`Loading Day ${day} trace…`} className="wt-empty-compact" />
        ) : visibleSteps.length === 0 ? (
          <Empty
            title={filter === "all" ? `No trace steps on Day ${day}` : `No ${filter} on Day ${day}`}
            description={filter === "all" ? `${seat} recorded no manual actions or policy firings.` : undefined}
            className="wt-empty-compact"
          />
        ) : (
          visibleSteps.map((step) => {
            const stepKey = `${step.order}-${step.label}`;
            const hasE10Peek =
              step.kind === "policy_fired" &&
              Boolean(step.policySource || (step.reads && step.reads.length > 0) || typeof step.failedStep === "number");
            const isExpanded = Boolean(expandedSteps[stepKey]);
            const isRefused = step.outcome === "refused";
            const kindLabel =
              step.kind === "manual_action"
                ? "Manual"
                : step.kind === "policy_fired"
                  ? step.outcome === "applied"
                    ? "Policy"
                    : step.outcome
                  : step.kind === "refusal" || step.kind === "reply_invalid"
                    ? "Refused"
                    : "Sleep";

            let primaryMeta = "";
            const techNotes: string[] = [];
            if (step.kind === "policy_fired") {
              const branchTxt = step.branch ? `Triggered ${step.branch} branch` : "Triggered policy";
              let stepsTxt = "";
              if (typeof step.stepsOk === "number" && typeof step.stepsTotal === "number") {
                if (step.stepsTotal === 1) {
                  stepsTxt = step.stepsOk === 1 ? "1 step" : "0 of 1 step";
                } else if (step.stepsOk === step.stepsTotal) {
                  stepsTxt = `${step.stepsTotal} steps`;
                } else {
                  stepsTxt = `${step.stepsOk} of ${step.stepsTotal} steps`;
                }
              }
              primaryMeta = stepsTxt ? `${branchTxt} · ${stepsTxt}` : branchTxt;
              if (typeof step.loopPasses === "number") techNotes.push(`${step.loopPasses} loops`);
              if (typeof step.evalNodes === "number") techNotes.push(`${step.evalNodes} nodes`);
              if (typeof step.allowanceLeft === "number") techNotes.push(`${step.allowanceLeft} slots`);
            } else if (step.detail) {
              primaryMeta = step.detail;
            }
            const techNoteText = techNotes.join(" · ");

            return (
              <div
                key={stepKey}
                role="listitem"
                class={cn("wt-trace-row", isRefused && "is-refused", hasE10Peek && "is-expandable", isExpanded && "is-expanded")}
              >
                <div
                  class="wt-trace-head"
                  onClick={
                    hasE10Peek
                      ? () => setExpandedSteps((prev) => ({ ...prev, [stepKey]: !prev[stepKey] }))
                      : undefined
                  }
                  role={hasE10Peek ? "button" : undefined}
                  tabIndex={hasE10Peek ? 0 : undefined}
                  aria-expanded={hasE10Peek ? isExpanded : undefined}
                  onKeyDown={
                    hasE10Peek
                      ? (e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setExpandedSteps((prev) => ({ ...prev, [stepKey]: !prev[stepKey] }));
                          }
                        }
                      : undefined
                  }
                >
                  <span class="wt-trace-title">{step.label}</span>
                  <span class="wt-trace-right">
                    {hasE10Peek && (
                      <span class="wt-e10-cue">{isExpanded ? "Hide E-10" : "E-10"}</span>
                    )}
                    <span class={cn("wt-kind-stamp", isRefused && "is-refused")}>{kindLabel}</span>
                  </span>
                </div>

                {(primaryMeta || techNoteText || typeof step.failedStep === "number") && (
                  <div class="wt-trace-meta">
                    <span class="wt-trace-meta-main">
                      {typeof step.failedStep === "number" && (
                        <span class="wt-failed-step-tag">Failed step #{step.failedStep}{primaryMeta ? " · " : ""}</span>
                      )}
                      {primaryMeta}
                    </span>
                    {techNoteText && (
                      <span class="wt-trace-meta-tech wt-mono" title={techNoteText}>
                        {techNoteText}
                      </span>
                    )}
                  </div>
                )}

                {step.reason && <div class="wt-trace-reason">{step.reason}</div>}

                {hasE10Peek && isExpanded && (
                  <div class="wt-e10-drawer" data-testid="policy-e10-drawer">
                    {step.policySource?.importedFrom && (
                      <div class={cn("wt-e10-import", step.policySource.importBroken && "is-broken")}>
                        {step.policySource.importBroken
                          ? `Broken library import (${step.policySource.importedFrom}): ${step.policySource.importError ?? "mismatch"}`
                          : `Imported · ${step.policySource.importedFrom}`}
                      </div>
                    )}
                    {step.reads && step.reads.length > 0 && (
                      <div class="wt-e10-section">
                        <span class="wt-field-label">Signal Reads ({step.reads.length})</span>
                        <div class="wt-e10-reads">
                          {step.reads.map((r) => (
                            <span key={`${r.ref}-${r.valueText}`} class="wt-read-stamp" title={r.ref}>
                              <strong>{r.name ?? r.ref}</strong> = {r.valueText}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    {step.policySource && (
                      <>
                        <div class="wt-e10-section">
                          <span class="wt-field-label">
                            When{typeof step.policySource.version === "number" ? ` · v${step.policySource.version}` : ""}
                          </span>
                          <pre class="wt-code-block">{step.policySource.triggerText}</pre>
                        </div>
                        {step.policySource.branchSteps.length > 0 && (
                          <div class="wt-e10-section">
                            <span class="wt-field-label">
                              {step.policySource.branchLabel.toUpperCase()} ({step.policySource.branchSteps.length}{" "}
                              {step.policySource.branchSteps.length === 1 ? "step" : "steps"})
                            </span>
                            <ol class="wt-e10-steps">
                              {step.policySource.branchSteps.map((stText, idx) => {
                                const isFailed = typeof step.failedStep === "number" && step.failedStep === idx;
                                return (
                                  <li key={idx} class={cn("wt-e10-step-line", isFailed && "is-failed-step")}>
                                    <span class="wt-e10-step-idx">#{idx}</span>
                                    <pre class="wt-e10-step-body">{stText}</pre>
                                    {isFailed && <span class="wt-e10-step-fail">failed</span>}
                                  </li>
                                );
                              })}
                            </ol>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {privateMode && isRealBase && (
        <div class="wt-private-section">
          <button
            type="button"
            class="ui-collapsible-trigger wt-private-toggle"
            aria-expanded={privateOpen}
            onClick={() => setPrivateOpen((prev) => !prev)}
          >
            <span>Raw Prompt &amp; Reply (ERIDU_PRIVATE=1)</span>
            <ChevronIcon open={privateOpen} />
          </button>
          {privateOpen && (
            <div class="wt-private-body">
              {privateLoading ? (
                <div class="wt-private-note">Reading private attempt…</div>
              ) : privateNote ? (
                <div class="wt-private-note">{privateNote}</div>
              ) : privateData ? (
                <>
                  <ToggleGroup label="Private attempt view">
                    <ToggleGroupItem pressed={privateTab === "reply"} onClick={() => setPrivateTab("reply")}>
                      Reply JSON
                    </ToggleGroupItem>
                    <ToggleGroupItem pressed={privateTab === "prompt"} onClick={() => setPrivateTab("prompt")}>
                      Prompt
                    </ToggleGroupItem>
                  </ToggleGroup>
                  <pre class="wt-pre">
                    {privateTab === "reply"
                      ? typeof privateData.reply === "string"
                        ? privateData.reply
                        : JSON.stringify(privateData.reply ?? {}, null, 2)
                      : String(privateData.prompt ?? "(empty prompt)")}
                  </pre>
                </>
              ) : null}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
