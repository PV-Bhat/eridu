import type { ObserverEvent } from "../events.gen";
import { invalidateRunCache, naturalCompare, openCachedRun, Run, setPackedRunLoader } from "../load";
import { agentName } from "../names";
import { exprText, policyWords, stepText, valueText } from "../program-words";
import type { DaySummary, MachinePolicy, MachineSignal, Manifest, Snapshot } from "../types";
import {
  applyExpectedD100Baseline,
  classifyAfterlifeSeries,
  formatRunDisplay,
  resolveModelBrand,
  type CorpusRunRecord,
} from "./brand";
import {
  buildFrameCacheKey,
  deletePersistedFramesByPrefix,
  getGameCacheStats,
  readPersistedDayFrame,
  recordColdCompute,
  recordMemoryCacheHit,
  recordServerCacheHit,
  writePersistedDayFrameIdle,
} from "./game-cache";
import { markBootPhase, recordWorkerFallbackUsed } from "./perf/boot-critical";
import { hexSpiral } from "./grid";
import { MUTED_ROOF_PALETTE } from "./roof-palette";
import {
  clearFastPacketFetchCache,
  getFastPacketFetch,
  lookupOpeningPacket,
  resolveFastEntry,
  startFastPacketFetch,
} from "../fast-entry";
export { resolveFastEntry };
import {
  ARCHITECTURAL_STYLES,
  ARCHITECTURAL_STYLE_BY_ID,
  BUILDING_ROLES,
  CLASSIC_MAXED_CITY_ID,
  CLASSIC_MAXED_CITY_NAME,
  CURRENT_FRAME_SCHEMA_VERSION,
  IMPERIAL_MONUMENTS_SHOWCASE_ID,
  IMPERIAL_MONUMENTS_SHOWCASE_NAME,
  MAX_BUILDING_LEVEL,
  MAX_CART_LEVEL,
  type AfterlifeLoadResult,
  type AfterlifePoint,
  type AfterlifeRegime,
  type AfterlifeSeries,
  type AgentActionLogItem,
  type AgentBoardPost,
  type AgentChatMessage,
  type AgentDistrictData,
  type ArchitecturalStyleId,
  type BlueprintRecord,
  type BuildingRole,
  type CartLedgerLeg,
  type CartPolicyRef,
  type CartTrip,
  type CastleCoreData,
  type CityTowerPlacement,
  type CommunitySubmissionMeta,
  type OpenEriduTheme,
  type PolicyActionItem,
  type PolicyBroadcast,
  type PolicyExecutionEvidence,
  type PolicyRecord,
  type PolicySignalInput,
  type ResearchDayFrame,
  type RoadAppearanceId,
  type RoleAggregate,
  type RunOption,
  type SignalEdge,
  type SignalEdgeKind,
  type SignalRecord,
  type TimelineMilestone,
} from "./types";
import {
  compilePolicyCircuit,
  normalizePolicyId,
  parseBuildingRole,
} from "./policy/policy-compiler";
import {
  attachEvidenceToCircuit,
  buildDayPolicyEvidenceIndex,
  countQueuedInboxBySeat,
} from "./policy/policy-evidence";
import { workerChannel } from "./worker-channel";

import {resolvePublicUrl} from "../public-url";
export {resolvePublicUrl};

/** Typed error thrown when loading a real recorded run fails (NEVER silently swapped with synthetic data!). */
export class RunLoadError extends Error {
  readonly runId: string;
  readonly day: number;

  constructor(runId: string, day: number, message: string) {
    super(message);
    this.name = "RunLoadError";
    this.runId = runId;
    this.day = day;
  }
}

export interface RawRunEntry {
  packed_continuation?: boolean;
  pack?: string;
  base: string;
  name: string;
  live?: boolean;
  status?: string;
  committed_days?: number;
  days?: number;
  mtime?: number;
  run_date?: string;
  n?: number;
  score?: number;
  seed?: string;
  compute_surplus?: number;
  model?: string;
  raw_model?: string;
  pin_status?: string;
  pin_id?: string;
  rules_sha256?: string;
  fingerprint?: string;
  prompt_framing?: "standard" | "contrib";
  switches?: Record<string, boolean | number | string>;
  afterlife_last_day?: number | null;
  afterlife_target_day?: number;
  afterlife_d100?: number | null;
  afterlife_d399?: number | null;
  afterlife_score?: number | null;
  afterlife_last_score?: number | null;
  afterlife_gain_d101?: number | null;
  afterlife_gain_pre_end?: number | null;
  afterlife_early_gain?: number | null;
  afterlife_late_gain?: number | null;
  afterlife_accel?: number | null;
  afterlife_regime?: AfterlifeRegime;
  afterlife_stalled?: boolean;
  afterlife_stall_verified?: boolean;
  afterlife_valid?: boolean;
  afterlife_malformed_reason?: string;
}

const VALID_ROLES = new Set<string>(BUILDING_ROLES);

function isBuildingRole(t: string): t is BuildingRole {
  return VALID_ROLES.has(t);
}

function emptyRoles(): Record<BuildingRole, RoleAggregate> {
  const rec = {} as Record<BuildingRole, RoleAggregate>;
  for (const role of BUILDING_ROLES) {
    rec[role] = { role, count: 0, maxLevel: 0, working: 0, starved: 0, idle: 0, pending: 0 };
  }
  return rec;
}

function districtRoofColor(index: number): number {
  return MUTED_ROOF_PALETTE[
    ((index % MUTED_ROOF_PALETTE.length) + MUTED_ROOF_PALETTE.length) % MUTED_ROOF_PALETTE.length
  ]!;
}

/** Normalize an agent reference ("@Agent-1", "Agent-1", "S00") into canonical seat id ("S00") if possible. */
function normalizeSeatRef(raw: unknown, seats: readonly string[], selfSeat: string): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim().replace(/^@/, "");
  if (s === "me" || s === selfSeat) return selfSeat;
  if (seats.includes(s)) return s;
  const m = /^Agent-(\d+)$/i.exec(s);
  if (m) {
    const idx = Number(m[1]) - 1;
    if (idx >= 0 && idx < seats.length) return seats[idx]!;
    const padded = `S${String(idx).padStart(2, "0")}`;
    if (seats.includes(padded)) return padded;
  }
  return null;
}

/** Parse either `["sig", "Agent-20/cloth_needed"]` or `["sig", "Agent-20", "cloth_needed"]` into canonical `(ownerSeat, signalName)`. */
function parseQualifiedSignalRef(
  rawArg1: unknown,
  rawArg2: unknown,
  selfSeat: string,
  seats: readonly string[],
): { ownerSeat: string; signalName: string } | null {
  if (typeof rawArg2 === "string" && rawArg2.trim()) {
    const resolved = normalizeSeatRef(rawArg1, seats, selfSeat);
    return { ownerSeat: resolved ?? selfSeat, signalName: rawArg2.trim() };
  }
  if (typeof rawArg1 === "string" && rawArg1.trim()) {
    const text = rawArg1.trim();
    const slash = text.indexOf("/");
    const colon = slash < 0 ? text.indexOf(":") : -1;
    const sep = slash >= 0 ? slash : colon;
    if (sep > 0 && sep < text.length - 1) {
      const lhs = text.slice(0, sep);
      const rhs = text.slice(sep + 1).trim();
      const resolved = normalizeSeatRef(lhs, seats, selfSeat);
      if (resolved && rhs) return { ownerSeat: resolved, signalName: rhs };
    }
    return { ownerSeat: selfSeat, signalName: text };
  }
  return null;
}

/** Recursively extract all inward signal reads from an expression or step AST. */
function collectSignalInputs(
  node: unknown,
  selfSeat: string,
  seats: readonly string[],
  out: PolicySignalInput[],
  seen: Set<string>,
  lookupVal: (owner: string, name: string) => { valueText: string; broken: boolean },
) {
  if (!Array.isArray(node) || node.length === 0) return;
  const op = node[0];
  if (op === "sig" || op === "prev" || op === "rose" || op === "sig_exists") {
    const parsed = parseQualifiedSignalRef(node[1], node.length >= 3 ? node[2] : undefined, selfSeat, seats);
    if (parsed) {
      const k = `${parsed.ownerSeat}|${parsed.signalName}|${op}`;
      if (!seen.has(k)) {
        seen.add(k);
        const info = lookupVal(parsed.ownerSeat, parsed.signalName);
        out.push({
          ownerSeat: parsed.ownerSeat,
          signalName: parsed.signalName,
          mode: op,
          valueText: info.valueText,
          broken: info.broken,
        });
      }
    }
    return;
  }
  for (let i = 0; i < node.length; i++) {
    collectSignalInputs(node[i], selfSeat, seats, out, seen, lookupVal);
  }
}

/** Strict allowlist of real Eridu policy action verbs so expression operators (`-`, `<=`, `var`, `and`) never leak into actions! */
const REAL_ACTION_VERBS = new Set<string>([
  "give",
  "take",
  "fill",
  "deliver",
  "sell",
  "build",
  "upgrade",
  "demolish",
  "list",
  "priority",
  "wake",
  "sleep",
  "compute",
  "post",
  "tell",
  "send",
  "broadcast",
  "group_message",
  "set_signal",
  "add_signal",
  "pulse",
  "clear_signal",
  "raise_flag",
  "clear_flag",
  "flag",
]);

/** Extract outward broadcasts & physical actions from a policy's `do` / `else` steps (recursing into `for`/`if`/`let` blocks!). */
function collectStepsCircuit(
  steps: readonly unknown[] | undefined,
  selfSeat: string,
  seats: readonly string[],
  readersBySignal: ReadonlyMap<string, string[]>,
  branch: "do" | "else",
  evidenceList: readonly PolicyExecutionEvidence[],
  broadcasts: PolicyBroadcast[],
  actions: PolicyActionItem[],
) {
  if (!Array.isArray(steps)) return;
  const branchEvidences = evidenceList.filter((e) => e.branch === branch && e.outcome !== "refused");
  let stepCursor = 0;
  const walk = (nodes: readonly unknown[]) => {
    for (const step of nodes) {
      if (!Array.isArray(step) || typeof step[0] !== "string") continue;
      const [verb, ...a] = step as [string, ...unknown[]];
      // Recurse into control-flow / binding wrappers so nested give/deliver/set_signal actions show up in 3D circuits!
      if (verb === "for" || verb === "foreach" || verb === "let" || verb === "when" || verb === "if" || verb === "block") {
        // Skip condition/binding expressions; inspect body step arrays cleanly
        for (const child of a) {
          if (Array.isArray(child)) {
            if (typeof child[0] === "string") {
              walk([child]);
            } else {
              walk(child);
            }
          }
        }
        continue;
      }
      if (!REAL_ACTION_VERBS.has(verb)) continue;
      const myStepIndex = stepCursor++;
      const confirmedByEvidence = branchEvidences.some((ev) => {
        if (ev.effects.length > 0) {
          // Match confirmed effect kind to verb (strictly evidence-gated!)
          return ev.effects.some((eff) => {
            if (verb === "give") return eff.kind === "give";
            if (verb === "take") return eff.kind === "take";
            if (verb === "fill") return eff.kind === "fill";
            if (verb === "deliver") return eff.kind === "deliver";
            if (verb === "sell") return eff.kind === "sell";
            if (verb === "build") return eff.kind === "build";
            if (verb === "upgrade") return eff.kind === "upgrade";
            if (verb === "demolish") return eff.kind === "demolish";
            if (verb === "list") return eff.kind === "list";
            if (verb === "wake") return eff.kind === "wake";
            if (verb === "sleep") return eff.kind === "sleep";
            if (verb === "post") return eff.kind === "post";
            if (verb === "tell" || verb === "send") return eff.kind === "tell";
            if (verb === "broadcast" || verb === "group_message") return eff.kind === "broadcast";
            return false;
          });
        }
        if (typeof ev.completedSteps === "number") {
          return myStepIndex < ev.completedSteps;
        }
        return false;
      });

      if (verb === "set_signal" || verb === "add_signal" || verb === "pulse" || verb === "clear_signal") {
        const name = typeof a[0] === "string" ? a[0] : exprText(a[0]);
        const targets = [...(readersBySignal.get(`${selfSeat}|${name}`) ?? [])].filter((s) => s !== selfSeat);
        broadcasts.push({
          kind: verb === "pulse" ? "pulse" : "signal",
          name,
          targetSeats: targets,
          summary: stepText(step),
        });
      } else if (verb === "raise_flag" || verb === "flag" || verb === "clear_flag") {
        const name = typeof a[0] === "string" ? a[0] : exprText(a[0]);
        broadcasts.push({
          kind: "flag",
          name,
          targetSeats: [...(readersBySignal.get(`${selfSeat}|${name}`) ?? [])].filter((s) => s !== selfSeat),
          summary: stepText(step),
        });
      } else if (verb === "tell" || verb === "send" || verb === "broadcast" || verb === "group_message") {
        // Sprint 3 binding R2 ruling: remove the 6-recipient broadcast cap!
        const target =
          verb === "broadcast"
            ? seats.filter((s) => s !== selfSeat)
            : verb === "group_message" && Array.isArray(a[0])
              ? a[0]
                  .map((r) => normalizeSeatRef(r, seats, selfSeat))
                  .filter((r): r is string => Boolean(r && r !== selfSeat))
              : (() => {
                  const ref = normalizeSeatRef(a[0], seats, selfSeat);
                  return ref && ref !== selfSeat ? [ref] : [];
                })();
        broadcasts.push({
          kind: verb === "broadcast" || verb === "group_message" ? "broadcast" : "tell",
          name: verb,
          targetSeats: target,
          summary: stepText(step),
        });
      } else {
        const item: PolicyActionItem = {
          verb,
          summary: stepText(step),
          executedToday: confirmedByEvidence,
          branch,
        };
        if (verb === "give" || verb === "take" || verb === "compute") {
          const ref = normalizeSeatRef(a[0], seats, selfSeat);
          if (ref) item.targetSeat = ref;
          if (typeof a[1] === "string") item.good = a[1];
          if (typeof a[2] === "number") item.qty = a[2];
        } else if (verb === "deliver") {
          item.targetSeat = "castle";
          if (typeof a[1] === "string") item.good = a[1];
          if (typeof a[2] === "number") item.qty = a[2];
        } else if (verb === "sell") {
          item.targetSeat = "harbor";
          if (typeof a[1] === "string") item.good = a[1];
          if (typeof a[2] === "number") item.qty = a[2];
        } else if (verb === "fill") {
          // Sprint 3 binding R2 ruling: `fill` resolves an arrived peer request (NEVER Castle!).
          const fillEff = branchEvidences
            .flatMap((ev) => ev.effects)
            .find((eff) => eff.kind === "fill" && eff.toSeat);
          if (fillEff?.toSeat && fillEff.toSeat !== selfSeat) item.targetSeat = fillEff.toSeat;
          if (typeof a[0] === "string") item.good = a[0];
          if (typeof a[1] === "number") item.qty = a[1];
        } else if (verb === "build" || verb === "upgrade" || verb === "demolish") {
          item.targetSeat = selfSeat;
          const role = parseBuildingRole(a[0]);
          if (role) item.targetRole = role;
          else if (typeof a[0] === "string" && isBuildingRole(a[0])) item.targetRole = a[0];
        } else if (verb === "wake" || verb === "sleep") {
          item.targetSeat = selfSeat;
        }
        actions.push(item);
      }
    }
  };
  walk(steps);
}

/**
 * Unified deterministic agent identity derived strictly from real building counts:
 *   - `specialization` and `archetype` ALWAYS come from the EXACT SAME dominant industry (ZERO contradiction!).
 *   - `rankTitle` tracks Guild leadership rank separately so mature Guildmasters keep distinct industry identities!
 */
function deriveIdentity(
  roles: Record<BuildingRole, RoleAggregate>,
  policyCount: number,
): { specialization: string; archetype: string; rankTitle?: string } {
  const guild = roles["guild hall"];
  const rankTitle =
    guild.count >= 100
      ? "Sovereign Guildmaster"
      : guild.count >= 4 || guild.maxLevel >= 3
        ? "Grand Guildmaster"
        : guild.count >= 1
          ? "Guild Architect"
          : undefined;

  const industries = ([
    {
      k: "wine",
      score: roles.winery.count * 2.2,
      maxLevel: roles.winery.maxLevel,
      specialization: "Winery & Trade",
      masterTitle: "Master Vintner",
      baseTitle: "Vintner",
    },
    {
      k: "grain",
      score: roles.farm.count * 1.1 + roles.bakery.count * 1.8,
      maxLevel: Math.max(roles.farm.maxLevel, roles.bakery.maxLevel),
      specialization: "Farming & Bakery",
      masterTitle: "Master Baker",
      baseTitle: "Grain Steward",
    },
    {
      k: "clay",
      score: roles["clay pit"].count * 1.1 + roles.kiln.count * 1.8,
      maxLevel: Math.max(roles["clay pit"].maxLevel, roles.kiln.maxLevel),
      specialization: "Kiln & Bricks",
      masterTitle: "Master Mason",
      baseTitle: "Brickmaker",
    },
    {
      k: "flax",
      score: roles["flax field"].count * 1.1 + roles.weavery.count * 1.8,
      maxLevel: Math.max(roles["flax field"].maxLevel, roles.weavery.maxLevel),
      specialization: "Flax & Weavery",
      masterTitle: "Master Weaver",
      baseTitle: "Clothier",
    },
    {
      k: "timber",
      score: roles.woodlot.count * 1.1 + roles.joinery.count * 1.8,
      maxLevel: Math.max(roles.woodlot.maxLevel, roles.joinery.maxLevel),
      specialization: "Timber & Joinery",
      masterTitle: "Timber Baron",
      baseTitle: "Master Joiner",
    },
  ] as const)
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.maxLevel - a.maxLevel);

  const top = industries[0];
  if (top) {
    return {
      specialization: top.specialization,
      archetype: top.maxLevel >= 3 ? top.masterTitle : top.baseTitle,
      rankTitle,
    };
  }
  if (roles.house.count > 0 || roles["great house"].count > 0) {
    return { specialization: "Residential & Civic", archetype: "Homesteader", rankTitle };
  }
  if (policyCount > 0) {
    return { specialization: "Automated Trading", archetype: "Guild Trader", rankTitle };
  }
  return { specialization: "Early Settlement", archetype: "Unsettled Pioneer", rankTitle };
}

/** Derive the agent's physical home HQ landmark name & portrait kind matching architecture.ts tiers! */
function deriveHomeBuilding(
  roles: Record<BuildingRole, RoleAggregate>,
  totalBuildings: number,
  isTopApex: boolean,
): { name: string; kind: "ziggurat" | "citadel" | "mega" | "guild" | "house" } {
  const gc = roles["guild hall"].count;
  if (isTopApex) return { name: "Sovereign Ziggurat", kind: "ziggurat" };
  if (gc >= 500 || (totalBuildings >= 1200 && gc >= 100)) return { name: "Grand Guild Citadel", kind: "citadel" };
  if (gc >= 100) return { name: "Grand Guild Basilica L3", kind: "mega" };
  if (gc >= 10) return { name: "Guild Compound L3", kind: "guild" };
  if (gc > 0) {
    const gLvl = gc >= 4 ? 3 : gc >= 2 ? 2 : Math.max(1, roles["guild hall"].maxLevel);
    return { name: `Guild Hall L${gLvl}`, kind: "guild" };
  }
  // Every district civic plaza in 3D features a columned starter Civic/Guild Hall even on early days -> keep portrait truthful to 3D!
  return { name: "District Guild Hall", kind: "guild" };
}

function classifyActionLogKind(text: string, isRefusal = false, verb?: string): AgentActionLogItem["kind"] {
  if (isRefusal) return "refused";
  const v = (verb ?? "").toLowerCase();
  const t = text.toLowerCase();
  if (v === "build" || /\bbuilt\b|\bstarted\b.*\bbuilding\b|\bplaced\b/.test(t)) return "built";
  if (v === "upgrade" || /\bupgrad/.test(t)) return "upgraded";
  if (v === "demolish" || /\bdemolish|\btore down\b/.test(t)) return "removed";
  if (
    v === "give" || v === "fill" || v === "sell" || v === "deliver" || v === "take" || v === "compute" ||
    /\bgave\b|\bsold\b|\bdeliver|\bfilled\b|\bsent\b.*\bcredit|\btook\b/.test(t)
  ) return "transfer";
  if (/\badded\b.*\b(policy|signal)|\bnew (policy|signal)|\bimported\b|\bpublished\b/.test(t)) return "policy-new";
  if (/\bdeleted\b|\bremoved\b.*\b(policy|signal)|\bdetached\b/.test(t)) return "policy-del";
  if (/\b(edited|updated|patched|paused|resumed|saved|wrote|set|cleared|pulsed)\b.*\b(policy|signal|program|reserve|wake)/.test(t)) return "policy-edit";
  if (v === "tell" || v === "send" || v === "broadcast" || v === "post" || /\bmessag|\bposted\b|\btold\b|\bbroadcast/.test(t)) return "message";
  return "other";
}

function formatActionDetail(verb: string, data: Record<string, unknown>): string {
  const args = Array.isArray(data.args) ? data.args : [];
  if (typeof data.detail === "string" && data.detail.trim()) return data.detail.trim();
  if (typeof data.summary === "string" && data.summary.trim()) return data.summary.trim();
  if (typeof data.text === "string" && data.text.trim()) {
    const t = data.text.trim();
    return `${verb || "post"}: ${t.length > 72 ? `${t.slice(0, 72)}…` : t}`;
  }
  const bits: string[] = [];
  if (verb) bits.push(verb);
  for (const k of ["type", "role", "good", "item", "qty", "amount", "to", "counterpart", "target", "policy", "name"]) {
    const v = data[k];
    if (v !== undefined && v !== null && v !== "") bits.push(String(v));
  }
  if (bits.length <= 1 && args.length > 0) {
    bits.push(args.map((x) => (typeof x === "string" || typeof x === "number" ? String(x) : "")).filter(Boolean).join(" "));
  }
  return bits.join(" ").trim() || "action";
}

// ---------------------------------------------------------------- Run Discovery & Selection

function makeSyntheticRunOption(id: string, name: string, agents: number): RunOption {
  const brand = resolveModelBrand("synthetic", name);
  const fmt = formatRunDisplay({ name, model: "synthetic", agents, kind: "synthetic", days: 30 });
  return {
    id,
    name,
    kind: "synthetic",
    agents,
    days: 30,
    status: "benchmark",
    modelId: brand.rawModelId,
    modelName: brand.modelName,
    labId: brand.labId,
    labName: brand.labName,
    labLogo: resolvePublicUrl(brand.logoUrl),
    labColor: brand.accentHex,
    displayTitle: fmt.title,
    scenario: fmt.scenario,
    isSmoke: false,
  };
}

export function isClassicMaxedCityId(sourceId?: string | null): boolean {
  if (!sourceId) return false;
  const clean = sourceId.trim();
  if (clean === CLASSIC_MAXED_CITY_ID || clean === "max-eridu") return true;
  return ARCHITECTURAL_STYLES.some((s) => s.maxedCityId === clean || `max-${s.id}` === clean);
}

export function parseMaxedStyleCityId(sourceId?: string | null): ArchitecturalStyleId | null {
  if (!sourceId) return null;
  const clean = sourceId.trim();
  if (clean === CLASSIC_MAXED_CITY_ID || clean === "max-eridu") return "rotunda_arcade";
  const matched = ARCHITECTURAL_STYLES.find(
    (s) => s.maxedCityId === clean || `max-${s.id}` === clean,
  );
  return matched ? matched.id : null;
}

function makeClassicMaxedRunOption(): RunOption {
  return {
    id: CLASSIC_MAXED_CITY_ID,
    name: CLASSIC_MAXED_CITY_NAME,
    kind: "synthetic",
    agents: 12,
    days: 100,
    status: "complete",
    modelId: "classic-eridu-metropolis",
    modelName: CLASSIC_MAXED_CITY_NAME,
    labId: "synthetic",
    labName: `Classic Eridu · L${MAX_BUILDING_LEVEL} Max`,
    labLogo: resolvePublicUrl("/brand/eridu-sunburst-128.png"),
    labColor: "#d4a44e",
    displayTitle: CLASSIC_MAXED_CITY_NAME,
    scenario: `12 districts · L${MAX_BUILDING_LEVEL} Max`,
    finalScore: 324_000,
    isSmoke: false,
    highestTier: MAX_BUILDING_LEVEL,
  };
}

export function isImperialMonumentsShowcaseId(sourceId?: string | null): boolean {
  if (!sourceId) return false;
  const clean = sourceId.trim().toLowerCase();
  return clean === IMPERIAL_MONUMENTS_SHOWCASE_ID || clean === "imperial-monuments-showcase";
}

function makeImperialMonumentsShowcaseRunOption(): RunOption {
  return {
    id: IMPERIAL_MONUMENTS_SHOWCASE_ID,
    name: IMPERIAL_MONUMENTS_SHOWCASE_NAME,
    kind: "synthetic",
    agents: 12,
    days: 100,
    status: "complete",
    modelId: "imperial-monuments-showcase",
    modelName: IMPERIAL_MONUMENTS_SHOWCASE_NAME,
    labId: "synthetic",
    labName: "Imperial Showcase · All 8 Wonders",
    labLogo: resolvePublicUrl("/brand/eridu-sunburst-128.png"),
    labColor: "#d9a94e",
    displayTitle: IMPERIAL_MONUMENTS_SHOWCASE_NAME,
    scenario: "12B Score · All 8 Monuments · Stage 6 Port",
    finalScore: 12_000_000_000,
    isSmoke: false,
    highestTier: MAX_BUILDING_LEVEL,
  };
}

export const SYNTHETIC_RUNS: readonly RunOption[] = [
  makeImperialMonumentsShowcaseRunOption(),
  makeClassicMaxedRunOption(),
  makeSyntheticRunOption("synthetic:n100", "Synthetic N=100 Scale Benchmark", 100),
  makeSyntheticRunOption("synthetic:n37", "Synthetic N=37 Regional Benchmark", 37),
];

let cachedRunsPromise: Promise<RunOption[]> | null = null;

export type CorpusRunOption = RunOption & { corpusOnly?: boolean };

export interface PackedRunBundleV1 {
  v: 1;
  manifest: Manifest;
  summary: DaySummary[];
  messages?: AgentChatMessage[];
  frames: ResearchDayFrame[];
}

export interface RunLoadProgressEvent {
  phase: "download" | "decompress" | "hydrate";
  loadedBytes: number;
  totalBytes: number | null;
  fraction: number;
}

export type RunLoadProgressCallback = (event: RunLoadProgressEvent) => void;

export type { AgentChatMessage, ResearchDayFrame };

/**
 * A packed run, read one day at a time. The day worker decodes an `.epack` once, keeps it in worker RAM, and hands
 * each requested day over on demand (starting with the initial day immediately, zero 100-frame re-serialization stall!).
 * Without a worker the page parses the whole pack and serves the same days from it.
 */
export interface PackedRunIndex {
  readonly manifest: Manifest;
  readonly summary: DaySummary[];
  /** The days of the pack, ascending. */
  readonly days: readonly number[];
  /** The score of the last frame of the pack. */
  readonly lastScore: number | undefined;
  /** The frame of `days[i]`, synchronously when already in page memory. */
  frameAt(i: number): ResearchDayFrame;
  /** Every message up to and including `day`, synchronously when already in page memory. */
  messagesThrough(day: number): AgentChatMessage[];
  /** Async day fetch backed by worker-resident pack cache (instant for initial day and cached days). */
  loadDayAt?(i: number): Promise<{ frame: ResearchDayFrame; messages: AgentChatMessage[] }>;
  /** True iff `day`'s frame is actually resident in page memory (not merely listed in `days`). */
  hasLoadedDay?(day: number): boolean;
}

/** What the day worker returns for a pack: the small parts as they are, and each day and message day as JSON bytes. */
export interface PackedSlices {
  manifest: Manifest;
  summary: DaySummary[];
  days: number[];
  lastScore: number | null;
  frames: Uint8Array[];
  messageDays: number[];
  messages: Uint8Array[];
}

/**
 * Splits a decoded pack into the slices of `PackedSlices`. The worker runs it, and the buffers of the result go to the
 * page as transferables. Frames and messages are sorted by day with a stable sort, as the page sorted them before.
 */
export function slicePackedBundle(bundle: PackedRunBundleV1): { slices: PackedSlices; transfer: ArrayBuffer[] } {
  const encoder = new TextEncoder();
  const frames = bundle.frames.slice().sort((a, b) => a.day - b.day);
  const messages = Array.isArray(bundle.messages) ? bundle.messages.slice().sort((a, b) => a.day - b.day) : [];
  const messageDays: number[] = [];
  const messageSlices: Uint8Array[] = [];
  for (let start = 0; start < messages.length; ) {
    const day = messages[start]!.day;
    let end = start;
    while (end < messages.length && messages[end]!.day === day) end++;
    messageDays.push(day);
    messageSlices.push(encoder.encode(JSON.stringify(messages.slice(start, end))));
    start = end;
  }
  const frameSlices = frames.map((f) => encoder.encode(JSON.stringify(f)));
  const slices: PackedSlices = {
    manifest: bundle.manifest,
    summary: Array.isArray(bundle.summary) ? bundle.summary : [],
    days: frames.map((f) => f.day),
    lastScore: bundle.frames.at(-1)?.score ?? null,
    frames: frameSlices,
    messageDays,
    messages: messageSlices,
  };
  return { slices, transfer: [...frameSlices, ...messageSlices].map((b) => b.buffer as ArrayBuffer) };
}

const EMPTY_SLICE = new Uint8Array(0);

/** The page side of `PackedSlices`: each day is parsed the first time it is asked for, and its bytes are let go. */
export function lazyPackedIndex(slices: PackedSlices): PackedRunIndex {
  const decoder = new TextDecoder();
  const frames: (ResearchDayFrame | undefined)[] = new Array(slices.days.length);
  const messages: (AgentChatMessage[] | undefined)[] = new Array(slices.messageDays.length);
  return {
    manifest: slices.manifest,
    summary: slices.summary,
    days: slices.days,
    lastScore: slices.lastScore ?? undefined,
    frameAt(i) {
      let frame = frames[i];
      if (!frame) {
        frame = JSON.parse(decoder.decode(slices.frames[i]!)) as ResearchDayFrame;
        frames[i] = frame;
        slices.frames[i] = EMPTY_SLICE;
      }
      return frame;
    },
    messagesThrough(day) {
      const out: AgentChatMessage[] = [];
      for (let k = 0; k < slices.messageDays.length && slices.messageDays[k]! <= day; k++) {
        let some = messages[k];
        if (!some) {
          some = JSON.parse(decoder.decode(slices.messages[k]!)) as AgentChatMessage[];
          messages[k] = some;
          slices.messages[k] = EMPTY_SLICE;
        }
        for (const m of some) out.push(m);
      }
      return out;
    },
  };
}

/** A pack that the page decoded itself, served through the same index. */
export function eagerPackedIndex(bundle: PackedRunBundleV1): PackedRunIndex {
  const frames = bundle.frames.slice().sort((a, b) => a.day - b.day);
  const messages = Array.isArray(bundle.messages) ? bundle.messages.slice().sort((a, b) => a.day - b.day) : [];
  return {
    manifest: bundle.manifest,
    summary: Array.isArray(bundle.summary) ? bundle.summary : [],
    days: frames.map((f) => f.day),
    lastScore: bundle.frames.at(-1)?.score,
    frameAt: (i) => frames[i]!,
    messagesThrough(day) {
      let n = 0;
      while (n < messages.length && messages[n]!.day <= day) n++;
      return messages.slice(0, n);
    },
  };
}

const packedRunUrlBySource = new Map<string, string>();
const packedBundleCache = new Map<string, Promise<PackedRunIndex>>();
const fullArchiveBundleCache = new Map<string, Promise<PackedRunIndex>>();
/** Packs whose index is in memory, so a day of theirs reads at once. */
const packedIndexReady = new Map<string, PackedRunIndex>();
const packedProgressListeners = new Map<string, Set<RunLoadProgressCallback>>();

/** Complete single-day entry packet baked by `scripts/bake-opening-packets.mjs` (`111x` smaller than flagship `.epack`). */
export interface EntryPacketV1 {
  v: 1;
  sourceId: string;
  packUrl?: string;
  packHash: string;
  manifest: Manifest;
  summary: DaySummary[];
  days: number[];
  lastScore: number | null;
  initialSlot: number;
  initialFrame: ResearchDayFrame;
  initialMessages: AgentChatMessage[];
  continuation: unknown | null;
}

async function fetchEntryPacket(sourceId: string, packetUrl: string, runName: string): Promise<EntryPacketV1> {
  const resolvedUrl = resolvePublicUrl(packetUrl);
  const shared = getFastPacketFetch(resolvedUrl) ?? startFastPacketFetch(resolvedUrl);
  const packet = (await shared) as EntryPacketV1;
  if (
    !packet ||
    packet.v !== 1 ||
    packet.sourceId !== sourceId ||
    !Array.isArray(packet.days) ||
    !packet.initialFrame
  ) {
    throw new Error("Malformed EntryPacketV1");
  }
  const cleanName = runName.trim();
  if (packet.continuation != null) {
    liveRunsWithoutAfterlife.delete(cleanName);
    if (!afterlifeRawCache.has(cleanName)) {
      afterlifeRawCache.set(cleanName, Promise.resolve({ status: "ok", raw: packet.continuation }));
    }
  } else if (packet.continuation === null && !afterlifeRawCache.has(cleanName)) {
    // Cache explicitly null continuations as missing so no-continuation packets never trigger /afterlife/ probes.
    liveRunsWithoutAfterlife.add(cleanName);
    afterlifeRawCache.set(cleanName, Promise.resolve({ status: "missing" }));
  }
  return packet;
}

function emitPackedProgress(sourceId: string, event: RunLoadProgressEvent): void {
  const listeners = packedProgressListeners.get(sourceId);
  if (!listeners || listeners.size === 0) return;
  for (const fn of listeners) {
    try {
      fn(event);
    } catch {
      // Never let a UI progress callback break run loading
    }
  }
}

export function registerPackedRunUrl(sourceId: string, packUrl: string): void {
  if (sourceId && packUrl) packedRunUrlBySource.set(sourceId, packUrl);
}

export function hasPackedRun(sourceId: string): boolean {
  return packedRunUrlBySource.has(sourceId);
}

async function decodeGzipOrJson<T>(buf: ArrayBuffer | Uint8Array): Promise<T> {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  if (isGzip && typeof DecompressionStream !== "undefined") {
    const viewCopy = new Uint8Array(bytes.byteLength);
    viewCopy.set(bytes);
    const stream = new Blob([viewCopy]).stream().pipeThrough(new DecompressionStream("gzip"));
    const text = await new Response(stream).text();
    return JSON.parse(text) as T;
  }
  const text = new TextDecoder().decode(bytes);
  return JSON.parse(text) as T;
}

async function readResponseWithProgress(
  res: Response,
  sourceId: string,
): Promise<Uint8Array> {
  const rawLen = res.headers?.get?.("content-length");
  const parsedLen = rawLen ? Number.parseInt(rawLen, 10) : NaN;
  const totalBytes = Number.isFinite(parsedLen) && parsedLen > 0 ? parsedLen : null;
  const reader = res.body?.getReader?.();
  if (!reader) {
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    emitPackedProgress(sourceId, {
      phase: "download",
      loadedBytes: bytes.byteLength,
      totalBytes: totalBytes ?? bytes.byteLength,
      fraction: 1,
    });
    return bytes;
  }
  const chunks: Uint8Array[] = [];
  let loadedBytes = 0;
  let lastEmitAt = 0;
  emitPackedProgress(sourceId, { phase: "download", loadedBytes: 0, totalBytes, fraction: 0 });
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
        emitPackedProgress(sourceId, { phase: "download", loadedBytes, totalBytes, fraction });
      }
    }
  }
  const combined = new Uint8Array(loadedBytes);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  emitPackedProgress(sourceId, {
    phase: "download",
    loadedBytes,
    totalBytes: totalBytes ?? loadedBytes,
    fraction: 1,
  });
  return combined;
}

function workerBackedPackedIndex(
  ref: PackedWorkerRefResult,
  sourceId: string,
  packUrl: string,
  publicBase: string,
  channel: NonNullable<ReturnType<typeof getDefaultDayWorkerChannel>>,
): PackedRunIndex {
  const frames: (ResearchDayFrame | undefined)[] = new Array(ref.days.length);
  const messagesBySlot: (AgentChatMessage[] | undefined)[] = new Array(ref.days.length);
  const inFlight = new Map<number, Promise<{ frame: ResearchDayFrame; messages: AgentChatMessage[] }>>();
  frames[ref.initialSlot] = ref.initialFrame;
  messagesBySlot[ref.initialSlot] = ref.initialMessages;

  const loadDayAt = async (i: number): Promise<{ frame: ResearchDayFrame; messages: AgentChatMessage[] }> => {
    const cachedFrame = frames[i];
    const cachedMessages = messagesBySlot[i];
    if (cachedFrame && cachedMessages) return { frame: cachedFrame, messages: cachedMessages };
    const existing = inFlight.get(i);
    if (existing) return existing;
    const p = (async () => {
      const out = await channel.submit({ kind: "getPackedFrame", source: sourceId, slot: i });
      if (out && "kind" in out && out.kind === "packedFrame") {
        frames[i] = out.frame;
        messagesBySlot[i] = out.messages;
        return { frame: out.frame, messages: out.messages };
      }
      // Worker evicted or restarted: re-decode at the requested day cleanly.
      const reOut = await channel.submit({
        kind: "decodePacked",
        source: sourceId,
        packUrl,
        publicBase,
        initialDay: ref.days[i],
      });
      if (reOut && "kind" in reOut && reOut.kind === "packedWorkerRef") {
        frames[reOut.initialSlot] = reOut.initialFrame;
        messagesBySlot[reOut.initialSlot] = reOut.initialMessages;
        return { frame: reOut.initialFrame, messages: reOut.initialMessages };
      }
      throw new RunLoadError(sourceId, ref.days[i] ?? 0, `Worker failed to serve packed slot ${i}`);
    })();
    inFlight.set(i, p);
    p.finally(() => {
      if (inFlight.get(i) === p) inFlight.delete(i);
    });
    return p;
  };

  return {
    manifest: ref.manifest,
    summary: ref.summary,
    days: ref.days,
    lastScore: ref.lastScore ?? undefined,
    frameAt(i) {
      const f = frames[i];
      if (!f) throw new Error(`Packed day slot ${i} not yet fetched from worker`);
      return f;
    },
    messagesThrough(day) {
      const idx = ref.days.indexOf(day);
      if (idx >= 0 && messagesBySlot[idx]) return messagesBySlot[idx]!;
      return ref.initialMessages.filter((m) => m.day <= day);
    },
    loadDayAt,
  };
}

function loadFullPackedArchive(sourceId: string, initialDay?: number): Promise<PackedRunIndex> {
  const existing = fullArchiveBundleCache.get(sourceId);
  if (existing) return existing;
  const packUrl = packedRunUrlBySource.get(sourceId);
  if (!packUrl) return Promise.reject(new RunLoadError(sourceId, 0, `No pack registered for ${sourceId}`));
  const p = (async (): Promise<PackedRunIndex> => {
    const channel = getDefaultDayWorkerChannel();
    if (channel && typeof document !== "undefined") {
      const publicBase = new URL(resolvePublicUrl("/"), document.baseURI).href;
      const workerOut = await channel.submit(
        { kind: "decodePacked", source: sourceId, packUrl, publicBase, initialDay },
        (ev) => emitPackedProgress(sourceId, ev),
      );
      if (workerOut && "kind" in workerOut && workerOut.kind === "packedWorkerRef" && workerOut.days.length > 0) {
        return workerBackedPackedIndex(workerOut, sourceId, packUrl, publicBase, channel);
      }
      if (workerOut && "kind" in workerOut && workerOut.kind === "packedSlices" && workerOut.slices.days.length > 0) {
        return lazyPackedIndex(workerOut.slices);
      }
    }
    const res = await fetch(resolvePublicUrl(packUrl), { cache: "force-cache" });
    if (!res.ok) throw new RunLoadError(sourceId, 0, `HTTP ${res.status} loading packed run ${packUrl}`);
    const bytes = await readResponseWithProgress(res, sourceId);
    emitPackedProgress(sourceId, {
      phase: "decompress",
      loadedBytes: bytes.byteLength,
      totalBytes: bytes.byteLength,
      fraction: 1,
    });
    const bundle = await decodeGzipOrJson<PackedRunBundleV1>(bytes);
    if (!bundle || !Array.isArray(bundle.frames) || bundle.frames.length === 0) {
      throw new RunLoadError(sourceId, 0, `Malformed packed run bundle ${packUrl}`);
    }
    return eagerPackedIndex(bundle);
  })();
  p.then(
    (index) => {
      if (fullArchiveBundleCache.get(sourceId) === p) packedIndexReady.set(sourceId, index);
    },
    () => {
      if (fullArchiveBundleCache.get(sourceId) === p) fullArchiveBundleCache.delete(sourceId);
    },
  );
  fullArchiveBundleCache.set(sourceId, p);
  return p;
}

function entryBackedPackedIndex(packet: EntryPacketV1, sourceId: string, runName: string): PackedRunIndex {
  const days = packet.days;
  const residentBySlot = new Map<number, { frame: ResearchDayFrame; messages: AgentChatMessage[] }>();
  const residentDaySet = new Set<number>([packet.initialFrame.day]);
  const inFlightSlot = new Map<number, Promise<{ frame: ResearchDayFrame; messages: AgentChatMessage[] }>>();
  residentBySlot.set(packet.initialSlot, { frame: packet.initialFrame, messages: packet.initialMessages });

  const loadDayAt = async (slot: number): Promise<{ frame: ResearchDayFrame; messages: AgentChatMessage[] }> => {
    const cached = residentBySlot.get(slot);
    if (cached) return cached;
    const pending = inFlightSlot.get(slot);
    if (pending) return pending;
    const targetDay = days[slot];
    const p = (async () => {
      // BOOT-2: Check for another exact-day EntryPacketV1 (e.g. Research switching Astra D45 <-> D13 <-> D100)
      // before falling back to downloading the full `.epack` archive!
      if (targetDay !== undefined) {
        const extraDef = lookupOpeningPacket(sourceId, targetDay);
        if (extraDef) {
          try {
            const extra = await fetchEntryPacket(sourceId, extraDef.packetUrl, runName);
            const loaded = { frame: extra.initialFrame, messages: extra.initialMessages };
            residentBySlot.set(slot, loaded);
            residentDaySet.add(extra.initialFrame.day);
            return loaded;
          } catch {
            // Fall through cleanly to full `.epack` archive.
          }
        }
      }
      const archive = await loadFullPackedArchive(sourceId, targetDay);
      const loaded = archive.loadDayAt
        ? await archive.loadDayAt(slot)
        : { frame: archive.frameAt(slot), messages: archive.messagesThrough(archive.frameAt(slot).day) };
      residentBySlot.set(slot, loaded);
      residentDaySet.add(loaded.frame.day);
      return loaded;
    })();
    inFlightSlot.set(slot, p);
    p.finally(() => {
      if (inFlightSlot.get(slot) === p) inFlightSlot.delete(slot);
    });
    return p;
  };
  return {
    manifest: packet.manifest,
    summary: Array.isArray(packet.summary) ? packet.summary : [],
    days,
    lastScore: packet.lastScore ?? undefined,
    frameAt(i) {
      const hit = residentBySlot.get(i);
      if (!hit) throw new Error(`Day slot ${i} requires deferred packet or archive load`);
      return hit.frame;
    },
    messagesThrough(day) {
      const slot = days.indexOf(day);
      const hit = slot >= 0 ? residentBySlot.get(slot) : undefined;
      if (hit) return hit.messages;
      return packet.initialMessages.filter((m) => m.day <= day);
    },
    loadDayAt,
    hasLoadedDay: (day) => residentDaySet.has(Math.round(day)),
  };
}

function loadPackedRunBundle(
  sourceId: string,
  onProgress?: RunLoadProgressCallback,
  initialDay?: number,
): Promise<PackedRunIndex> {
  if (onProgress) {
    let set = packedProgressListeners.get(sourceId);
    if (!set) {
      set = new Set();
      packedProgressListeners.set(sourceId, set);
    }
    set.add(onProgress);
  }
  const cleanupListener = () => {
    if (!onProgress) return;
    const set = packedProgressListeners.get(sourceId);
    if (!set) return;
    set.delete(onProgress);
    if (set.size === 0) packedProgressListeners.delete(sourceId);
  };
  const existing = packedBundleCache.get(sourceId);
  if (existing) {
    return existing.finally(cleanupListener);
  }
  const packUrl = packedRunUrlBySource.get(sourceId);
  const runName = /^runs\/([^/]+)\/export$/.exec(sourceId)?.[1] ?? sourceId;
  const entryDef =
    initialDay !== undefined && initialDay > 0
      ? lookupOpeningPacket(sourceId, initialDay)
      : lookupOpeningPacket(sourceId, 100);
  if (!packUrl && !entryDef) {
    cleanupListener();
    return Promise.reject(new RunLoadError(sourceId, 0, `No pack registered for ${sourceId}`));
  }
  if (entryDef) {
    if (!packUrl) registerPackedRunUrl(sourceId, entryDef.packUrl);
    const p = (async (): Promise<PackedRunIndex> => {
      try {
        emitPackedProgress(sourceId, { phase: "download", loadedBytes: 0, totalBytes: null, fraction: 0.1 });
        const packet = await fetchEntryPacket(sourceId, entryDef.packetUrl, runName);
        emitPackedProgress(sourceId, { phase: "hydrate", loadedBytes: 1, totalBytes: 1, fraction: 1 });
        return entryBackedPackedIndex(packet, sourceId, runName);
      } catch {
        // Fallback seamlessly to full `.epack` archive if opening packet is missing or corrupt.
        return loadFullPackedArchive(sourceId, initialDay);
      }
    })();
    p.then(
      (index) => {
        if (packedBundleCache.get(sourceId) === p) packedIndexReady.set(sourceId, index);
      },
      () => {
        if (packedBundleCache.get(sourceId) === p) packedBundleCache.delete(sourceId);
      },
    );
    packedBundleCache.set(sourceId, p);
    return p.finally(cleanupListener);
  }

  const p = loadFullPackedArchive(sourceId, initialDay);
  p.then(
    (index) => {
      if (packedBundleCache.get(sourceId) === p) packedIndexReady.set(sourceId, index);
    },
    () => {
      if (packedBundleCache.get(sourceId) === p) packedBundleCache.delete(sourceId);
    },
  );
  packedBundleCache.set(sourceId, p);
  return p.finally(cleanupListener);
}

/** The frame of one day of a pack that is in memory, with the parts that the page adds. Each day is built once. */
async function hydratePackedDay(
  resolvedId: string,
  index: PackedRunIndex,
  i: number,
  afterlifeRes: AfterlifeLoadResult,
): Promise<ResearchDayFrame> {
  const dayNum = index.days[i];
  if (dayNum !== undefined) {
    const quickCached = dayFrameCache.get(`${resolvedId}|${dayNum}`);
    if (quickCached) return quickCached;
  }
  const loaded = index.loadDayAt
    ? await index.loadDayAt(i)
    : (() => {
        const frame = index.frameAt(i);
        return { frame, messages: index.messagesThrough(frame.day) };
      })();
  const raw = loaded.frame;
  const key = `${resolvedId}|${raw.day}`;
  const cached = dayFrameCache.get(key);
  if (cached) return cached;
  const hydrated: ResearchDayFrame = {
    ...raw,
    labLogo: raw.labLogo ? resolvePublicUrl(raw.labLogo) : raw.labLogo,
    messages: loaded.messages,
    eventsUnavailable: false,
    eventsLoadError: null,
    afterlifeResult: afterlifeRes,
    ...(afterlifeRes.series ? { afterlife: afterlifeRes.series } : {}),
  };
  dayFrameCache.set(key, hydrated);
  return hydrated;
}

function synthesizeSnapshotFromFrame(frame: ResearchDayFrame): Snapshot {
  const seats: Record<string, unknown> = {};
  for (const a of frame.agents) {
    seats[a.seat] = {
      coin: a.coin,
      debt: a.ledger?.debt ?? 0,
      wealth: a.wealth,
      workers: a.workers,
      stock: a.stock,
      ledger: a.ledger ?? { coin: a.coin, debt: 0, stock: 0, escrow: 0, buildings: 0 },
      post: a.boardPost ? { text: a.boardPost.text, version: a.boardPost.version, readers: a.boardPost.readers } : null,
      auto: {
        awake: a.awake,
        effort: a.effort,
        balance: a.computeBalance,
        sleep: a.sleepUntil != null ? { until: a.sleepUntil } : null,
        machine: {
          nodes_used: a.loopPassesToday + a.policyCount * 4,
          policies: Object.fromEntries(a.policies.map((p) => [p.id, { name: p.name, version: p.version }])),
          policy_order: a.policies.map((p) => p.id),
          history: Object.fromEntries(
            a.policies
              .filter((p) => p.firedToday > 0 || p.refusedToday > 0)
              .map((p) => [
                p.id,
                [{ day: frame.day, outcome: p.outcomeToday, reason: p.reasonToday }],
              ]),
          ),
        },
      },
    };
  }
  return {
    day: frame.day,
    score: frame.score,
    wealth: frame.ledgerTotals?.totalWealth ?? frame.score,
    compute_surplus: frame.ledgerTotals?.computeSurplus ?? 0,
    buildings: {},
    seats,
    orders: {},
    traders: {},
    messages: {},
    castle: { level: frame.castle.level, book_value: 0 },
    monuments: {
      built: frame.castle.monumentsBuilt.map((kind) => ({ kind })),
      projects: Object.fromEntries(frame.castle.monumentsInProgress.map((k) => [k, {}])),
    },
  } as unknown as Snapshot;
}

function synthesizeEventsFromFrame(frame: ResearchDayFrame): ObserverEvent[] {
  const out: ObserverEvent[] = [];
  let seq = 1;
  for (const a of frame.agents) {
    if (a.awake) {
      out.push({
        day: frame.day,
        eid: `p-${frame.day}-${seq++}`,
        phase: "wakes",
        type: "wake_opened",
        seat: a.seat,
        data: { cause: a.wakeCause ?? "scheduled turn", effort: a.effort },
      } as unknown as ObserverEvent);
    }
    for (const p of a.policies) {
      if (p.firedToday > 0 || p.refusedToday > 0) {
        out.push({
          day: frame.day,
          eid: `p-${frame.day}-${seq++}`,
          phase: "policies",
          type: "policy_fired",
          seat: a.seat,
          data: {
            policy: p.id,
            name: p.name,
            outcome: p.outcomeToday,
            reason: p.reasonToday,
            passes: Math.max(1, p.loopPassesToday + 1),
          },
        } as unknown as ObserverEvent);
      }
    }
    for (const act of a.recentActions ?? []) {
      if (act.source === "hand" || act.kind === "refused") {
        out.push({
          day: frame.day,
          eid: `p-${frame.day}-${seq++}`,
          phase: act.source === "auto" ? "policies" : "actions",
          type: act.kind === "refused" ? "action_refused" : "action_applied",
          seat: a.seat,
          data: {
            verb: act.kind,
            detail: act.detail,
            reason: act.reason,
            policy: act.source === "auto" ? act.sourceLabel : undefined,
          },
        } as unknown as ObserverEvent);
      }
    }
  }
  return out;
}

// Wire packed `.epack` runs directly into `openCachedRun()` so Economy, Timeline & WakeTrace work with ZERO 404s!
setPackedRunLoader(async (base: string) => {
  if (!hasPackedRun(base) && cachedRunsPromise) {
    await cachedRunsPromise.catch(() => [] as RunOption[]);
  }
  const resolved = hasPackedRun(base)
    ? base
    : (packedRunUrlBySource.has(`runs/${base}/export`) ? `runs/${base}/export` : base);
  if (!hasPackedRun(resolved)) return null;
  const index = await loadPackedRunBundle(resolved);
  const run = new Run(async () => null);
  run.manifest = index.manifest;
  run.summary = index.summary;
  run.delivery = {} as Run["delivery"];
  run.compute = {} as Run["compute"];
  const slotOfDay = new Map<number, number>();
  index.days.forEach((d, i) => slotOfDay.set(d, i));
  const count = index.days.length;
  run.snapshot = async (day: number) => {
    const slot = slotOfDay.get(day) ?? (count > 0 ? Math.max(0, Math.min(count - 1, day - 1)) : -1);
    if (slot < 0) throw new Error(`Missing packed day ${day}`);
    const frame = index.loadDayAt ? (await index.loadDayAt(slot)).frame : index.frameAt(slot);
    return synthesizeSnapshotFromFrame(frame);
  };
  run.dayEvents = async (day: number) => {
    const slot = slotOfDay.get(day);
    if (slot === undefined) return [];
    const frame = index.loadDayAt ? (await index.loadDayAt(slot)).frame : index.frameAt(slot);
    return synthesizeEventsFromFrame(frame);
  };
  return run;
});

/** Clear cached run index (used on explicit Retry or in tests). */
export function resetRunListCache(): void {
  cachedRunsPromise = null;
  packedRunUrlBySource.clear();
  packedBundleCache.clear();
  fullArchiveBundleCache.clear();
  packedIndexReady.clear();
  clearFastPacketFetchCache();
}

/** True iff this run entry was hydrated from the tracked corpus JSON (no local 3D `runs/<id>/` folder present). */
export function isCorpusOnlyRun(run?: RunOption | null): boolean {
  return Boolean(run && (run as CorpusRunOption).corpusOnly === true);
}

/** Static registry entry emitted by `tools/build_city_registry.py` into `viewer/public/cities/registry.json`. */
export interface CommunityRegistryEntry {
  slug: string;
  title: string;
  tagline?: string;
  author: string;
  engineVersion?: string;
  verifiedStatus: "verified_vanilla" | "verified_custom_mod" | "self_reported";
  customMods?: string[];
  modSpecs?: Record<string, { growthFactor?: number; towerValueFactor?: number; act2UpkeepFactor?: number; summary?: string }>;
  bundleSha256?: string;
  highestTier?: number;
  uniqueBlueprints?: number;
  totalTowers?: number;
  adoptionRate?: number;
  runMode?: "reference" | "llm";
  cityThemeName?: string;
  cityTheme?: OpenEriduTheme | null;
  hasCityTheme?: boolean;
  hasAfterlife?: boolean;
  manifestPath?: string;
  summaryPath?: string;
  agents?: number;
  days?: number;
  score?: number;
  seed?: string;
  model?: string;
  sourceRepoUrl?: string;
  submittedAt?: string;
  afterlifeLastDay?: number | null;
  afterlifeTargetDay?: number;
  afterlifeLastScore?: number;
  afterlifeRegime?: AfterlifeRegime;
  afterlifeStalled?: boolean;
  afterlifeStallVerified?: boolean;
  afterlifeAccel?: number | null;
}

const communitySlugSet = new Set<string>();
const communityMetaBySlug = new Map<string, CommunityRegistryEntry>();

/** True iff `sourceId` addresses a static OpenEridu community city (`cities/<slug>`). */
export function isCommunitySourceId(sourceId?: string | null): boolean {
  return Boolean(sourceId && sourceId.startsWith("cities/"));
}

/** Hydrate `viewer/public/cities/registry.json` into playable `RunOption[]` for static hosting. */
export function hydrateCommunityCities(
  doc: { cities?: readonly CommunityRegistryEntry[] } | readonly CommunityRegistryEntry[] | null | undefined,
): RunOption[] {
  const entries: readonly CommunityRegistryEntry[] = Array.isArray(doc)
    ? doc
    : doc && typeof doc === "object" && "cities" in doc && Array.isArray(doc.cities)
      ? doc.cities
      : [];
  const out: RunOption[] = [];
  for (const c of entries) {
    const slug = typeof c?.slug === "string" ? c.slug.trim() : "";
    if (!slug || !/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(slug)) continue;
    communitySlugSet.add(slug);
    communityMetaBySlug.set(slug, c);
    const brand = resolveModelBrand(c.model ?? "openeridu", slug);
    const days = Math.max(1, typeof c.days === "number" && Number.isFinite(c.days) ? Math.round(c.days) : 100);
    const agents = typeof c.agents === "number" && c.agents > 0 ? Math.round(c.agents) : undefined;
    const score = typeof c.score === "number" && Number.isFinite(c.score) ? Math.round(c.score) : undefined;
    out.push({
      id: `cities/${slug}`,
      name: slug,
      kind: "real",
      agents,
      days,
      status: "complete",
      modelId: c.model ?? "openeridu-swarm",
      rawModel: c.model ?? "openeridu-swarm",
      modelName: c.title || brand.modelName,
      labId: brand.labId,
      labName: c.author ? `Open Eridu · ${c.author}` : "Open Eridu",
      labLogo: resolvePublicUrl(c.model ? brand.logoUrl : "/brand/eridu-sunburst-128.png"),
      labColor: c.cityTheme?.accentHex ?? (c.verifiedStatus === "verified_custom_mod" ? "#c85a32" : c.verifiedStatus === "self_reported" ? "#d97706" : "#e2b466"),
      displayTitle: c.title || slug,
      scenario: "Open Eridu",
      seed: c.seed ?? undefined,
      finalScore: score,
      isSmoke: false,
      afterlifeLastDay: c.afterlifeLastDay ?? null,
      afterlifeTargetDay: c.afterlifeTargetDay,
      afterlifeLastScore: c.afterlifeLastScore,
      afterlifeAccel: c.afterlifeAccel ?? null,
      afterlifeRegime: c.afterlifeRegime ?? "none",
      afterlifeStalled: c.afterlifeStalled ?? false,
      afterlifeStallVerified: c.afterlifeStallVerified ?? false,
      isCommunityCity: true,
      communitySlug: slug,
      submissionAuthor: c.author || "Community",
      submissionTagline: c.tagline,
      verifiedStatus:
        c.verifiedStatus === "verified_custom_mod"
          ? "verified_custom_mod"
          : c.verifiedStatus === "self_reported"
            ? "self_reported"
            : "verified_vanilla",
      customMods: Array.isArray(c.customMods) ? c.customMods : [],
      ...(c.modSpecs && typeof c.modSpecs === "object" ? { modSpecs: c.modSpecs } : {}),
      highestTier: typeof c.highestTier === "number" ? c.highestTier : undefined,
      uniqueBlueprints: typeof c.uniqueBlueprints === "number" ? c.uniqueBlueprints : undefined,
      cityThemeName: c.cityThemeName ?? c.cityTheme?.name,
      bundleSha256: c.bundleSha256,
      ...(typeof c.totalTowers === "number" ? { totalTowers: c.totalTowers } : {}),
      ...(typeof c.adoptionRate === "number" ? { adoptionRate: c.adoptionRate } : {}),
      ...(c.runMode === "reference" || c.runMode === "llm" ? { runMode: c.runMode } : {}),
    } as RunOption);
  }
  return out;
}

async function fetchCommunityRegistryQuietly(): Promise<RunOption[]> {
  if (typeof fetch !== "function") return [];
  try {
    const res = await fetch(resolvePublicUrl("/cities/registry.json"), { cache: "default" });
    if (!res.ok) return [];
    const doc = (await res.json()) as { cities?: readonly CommunityRegistryEntry[] } | readonly CommunityRegistryEntry[];
    return hydrateCommunityCities(doc);
  } catch {
    return [];
  }
}

/** Pre-seed in-memory continuation payload from tracked `docs/eridu-v11-corpus.json` (zero 404 requests to `/afterlife/*.json`!). */
export function seedCorpusAfterlifeSeries(
  runName: string,
  raw: { to: number; series: Record<string, number> },
): void {
  const clean = runName.trim();
  if (!clean) return;
  afterlifeRawCache.set(clean, Promise.resolve({ status: "ok", raw }));
  afterlifeLastErrorByRun.delete(clean);
}

/**
 * Hydrate all tracked corpus runs (`docs/eridu-v11-corpus.json`) into `RunOption[]` tagged with `corpusOnly: true`,
 * AND seed all 76 full daily continuation series directly into `afterlifeRawCache` so Findings (Fig. 1/2/3, CSV/JSON/BibTeX)
 * and Archive work 100% identically on a fresh git clone with zero `runs/` directory!
 */
export function hydrateCorpusRuns(corpus: { runs?: readonly CorpusRunRecord[] }): CorpusRunOption[] {
  const records = Array.isArray(corpus?.runs) ? corpus.runs : [];
  const out: CorpusRunOption[] = [];
  for (const r of records) {
    if (!r?.name) continue;
    const days = Math.max(1, r.committed_days ?? r.days ?? 100);
    const agents = typeof r.n === "number" && r.n > 0 ? r.n : undefined;
    const rawModel = r.raw_model || r.model || "";
    const brand = resolveModelBrand(rawModel, r.name);
    const fmt = formatRunDisplay({
      name: r.name,
      model: rawModel,
      agents,
      seed: r.seed ?? undefined,
      kind: "real",
      days,
    });
    const score = typeof r.score === "number" && Number.isFinite(r.score) ? Math.round(r.score) : undefined;
    const extRec = r as CorpusRunRecord & { prompt_framing?: "standard" | "contrib"; run_date?: string };
    const promptFraming: "standard" | "contrib" =
      extRec.prompt_framing === "contrib" ||
      (typeof r.rules_sha256 === "string" && r.rules_sha256.startsWith("840d438b")) ||
      /(?:^|-)contrib(?:$|-)/i.test(r.name)
        ? "contrib"
        : "standard";
    let afterlifeFields: Partial<RunOption> = {
      afterlifeLastDay: null,
      afterlifeAccel: null,
      afterlifeRegime: "none",
      afterlifeStalled: false,
      afterlifeStallVerified: false,
    };
    if (r.afterlife && Array.isArray(r.afterlife.series) && r.afterlife.series.length > 0) {
      const seriesObj: Record<string, number> = {};
      for (const [d, v] of r.afterlife.series) seriesObj[String(d)] = v;
      const rawMo = { to: r.afterlife.to ?? 400, series: seriesObj };
      seedCorpusAfterlifeSeries(r.name, rawMo);
      const cls = classifyAfterlifeSeries(r.name, rawMo, {
        expectedD100Score: score && score > 0 ? score : undefined,
        expectedTargetDay: 400,
      });
      if (cls && cls.valid) {
        afterlifeFields = {
          afterlifeLastDay: cls.lastDay,
          afterlifeTargetDay: cls.targetDay,
          afterlifeD100: cls.d100Score,
          afterlifeD399: cls.d399Score ?? undefined,
          afterlifeLastScore: cls.lastScore,
          afterlifeGainD101: cls.gainD101,
          afterlifeGainPreEnd: cls.gainPreEnd,
          afterlifeEarlyGain: cls.earlyMeanGain,
          afterlifeLateGain: cls.lateMeanGain,
          afterlifeAccel: cls.accelRatio,
          afterlifeRegime: cls.regime,
          afterlifeStalled: cls.stallVerified,
          afterlifeStallVerified: cls.stallVerified,
        };
      }
    }
    const cleanCorpusName = r.name.trim();
    if (!catalogAfterlifeMetaByName.has(cleanCorpusName)) {
      const hasCont = afterlifeFields.afterlifeLastDay != null && afterlifeFields.afterlifeRegime !== "none";
      catalogAfterlifeMetaByName.set(cleanCorpusName, {
        packed_continuation: hasCont,
        afterlifeLastDay: afterlifeFields.afterlifeLastDay ?? null,
        afterlifeRegime: afterlifeFields.afterlifeRegime ?? "none",
        hasAfterlife: hasCont,
      });
    }
    out.push({
      id: `runs/${r.name}/export`,
      name: r.name,
      kind: "real",
      agents,
      days,
      status: "complete",
      modelId: brand.rawModelId,
      rawModel: rawModel || brand.rawModelId,
      modelName: brand.modelName,
      labId: brand.labId,
      labName: brand.labName,
      labLogo: resolvePublicUrl(brand.logoUrl),
      labColor: brand.accentHex,
      displayTitle: fmt.title,
      scenario: fmt.scenario,
      seed: r.seed ?? undefined,
      finalScore: score,
      isSmoke: fmt.isSmoke,
      runDate: extRec.run_date,
      rulesSha: r.rules_sha256 ?? undefined,
      fingerprint: r.fingerprint ?? undefined,
      pinStatus: r.pin_status ?? undefined,
      pinId: r.pin_id ?? undefined,
      promptFraming,
      ...afterlifeFields,
      corpusOnly: true,
    });
  }
  out.sort((a, b) => {
    if (a.name === "astra-castle-n20-01") return -1;
    if (b.name === "astra-castle-n20-01") return 1;
    const aN = a.agents ?? 0;
    const bN = b.agents ?? 0;
    if (aN !== bN) return bN - aN;
    return (b.finalScore ?? -1) - (a.finalScore ?? -1) || naturalCompare(a.name, b.name);
  });
  return out;
}

async function fetchCorpusDocQuietly(): Promise<{ runs?: readonly CorpusRunRecord[] } | null> {
  for (const corpusPath of ["/corpus/eridu-all-runs-corpus.json", "/corpus/eridu-v11-corpus.json"]) {
    try {
      const corpusRes = await fetch(resolvePublicUrl(corpusPath), { cache: "default" });
      if (!corpusRes.ok) continue;
      const corpusDoc = (await corpusRes.json()) as { runs?: readonly CorpusRunRecord[] };
      if (corpusDoc && Array.isArray(corpusDoc.runs) && corpusDoc.runs.length > 0) {
        return corpusDoc;
      }
    } catch {
      // Try fallback corpus path cleanly
    }
  }
  return null;
}

/** Same catalog the Research stage and Bench read. Every row carries a `.epack` path. */
export const PUBLIC_RUNS_INDEX_URL = "/runs/index.json" as const;

async function fetchPublicRunsIndexQuietly(): Promise<RawRunEntry[]> {
  try {
    const res = await fetch(resolvePublicUrl(PUBLIC_RUNS_INDEX_URL), { cache: "default" });
    if (!res.ok) return [];
    const rows = (await res.json()) as unknown;
    if (!Array.isArray(rows)) return [];
    const valid = (rows as RawRunEntry[]).filter(
      (r) => Boolean(r?.base && r?.name && typeof r.pack === "string" && r.pack.trim()),
    );
    // Register every published pack immediately (7 KB file!) so deep links never stall on `/runs.json` + corpus!
    for (const r of valid) {
      if (!hasPackedRun(r.base)) registerPackedRunUrl(r.base, r.pack!.trim());
    }
    return valid;
  } catch {
    return [];
  }
}

/**
 * Adds the rows of `/runs/index.json` that `/runs.json` lacks. Production already merges them into `runs.json`, but a
 * dev or preview catalog, or static hosting without `runs.json`, would otherwise leave their packs unregistered, and the
 * replay would look for a missing `observer/run_manifest.json`.
 */
export function mergePublicRunsIndex(list: readonly RawRunEntry[], index: readonly RawRunEntry[]): RawRunEntry[] {
  if (index.length === 0) return [...list];
  const byName = new Map(index.map((r) => [r.name.trim(), r] as const));
  const merged = list.map((r) => {
    const extra = r?.name ? byName.get(r.name.trim()) : undefined;
    if (!extra) return r;
    byName.delete(r.name.trim());
    // A row without a pack (for example a local export) still gets the published pack.
    return typeof r.pack === "string" && r.pack.trim() ? r : { ...r, pack: extra.pack };
  });
  return [...merged, ...byName.values()];
}

async function fetchRunsCatalogUncached(liveRefresh = false): Promise<RunOption[]> {
  if (typeof fetch !== "function") {
    throw new RunLoadError("runs.json", 0, "Fetch API is unavailable; cannot load /runs.json");
  }
  const communityPromise = fetchCommunityRegistryQuietly();
  // Defer redundant /runs/index.json and heavy 779 KB corpus fetch until /runs.json actually lacks them!
  let res: Response | null;
  try {
    const endpoint = liveRefresh ? `/runs.json?live=1&_t=${Date.now()}` : "/runs.json";
    res = await fetch(resolvePublicUrl(endpoint), { cache: "no-store" });
  } catch (err) {
    const [community, index] = await Promise.all([communityPromise, fetchPublicRunsIndexQuietly()]);
    if (index.length === 0) {
      if (community.length > 0) {
        return [...community, ...SYNTHETIC_RUNS];
      }
      const msg = err instanceof Error ? err.message : String(err ?? "network error");
      throw new RunLoadError("runs.json", 0, `Failed to fetch /runs.json: ${msg}`);
    }
    res = null;
  }
  let list: RawRunEntry[];
  if (res === null || res.status === 404) {
    // Plain static hosting of `dist/` where `/runs.json` is absent: treat cleanly as empty local `runs/` and hydrate community + corpus!
    list = [];
  } else if (!res.ok) {
    throw new RunLoadError("runs.json", 0, `Failed to load /runs.json (HTTP ${res.status})`);
  } else {
    try {
      list = (await res.json()) as RawRunEntry[];
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? "invalid JSON");
      throw new RunLoadError("runs.json", 0, `Malformed /runs.json response: ${msg}`);
    }
    if (!Array.isArray(list)) {
      throw new RunLoadError("runs.json", 0, "Invalid /runs.json payload (expected array)");
    }
  }
  // Skip redundant `/runs/index.json` ONLY when `/runs.json` already ships post-freeze `runs/packs/` entries (merged preview/prod catalog).
  const needsPublicIndex =
    list.length === 0 || !list.some((r) => typeof r?.pack === "string" && r.pack.trim().replace(/^\/+/, "").startsWith("runs/packs/"));
  const indexPromise = needsPublicIndex ? fetchPublicRunsIndexQuietly() : Promise.resolve([] as RawRunEntry[]);
  list = mergePublicRunsIndex(list, await indexPromise);
  const community = await communityPromise;
  const real: RunOption[] = [];
  for (const r of list) {
    if (!r?.base || !r?.name) continue;
    const isLiveInProgress = Boolean(r.live) && (r.status === "in progress" || r.live === true);
    const hasRecordedAfterlife = Boolean(r.afterlife_regime && r.afterlife_regime !== "none");
    const resolvedLastDay = r.afterlife_valid === false ? null : (r.afterlife_last_day ?? null);
    const resolvedRegime: AfterlifeRegime = r.afterlife_valid === false ? "incomplete" : (r.afterlife_regime ?? "none");
    const cleanName = r.name.trim();
    catalogAfterlifeMetaByName.set(cleanName, {
      packed_continuation: r.packed_continuation,
      afterlifeLastDay: resolvedLastDay,
      afterlifeRegime: resolvedRegime,
      hasAfterlife:
        r.packed_continuation !== false &&
        resolvedLastDay != null &&
        resolvedRegime !== "none",
    });
    if (
      r.packed_continuation === false ||
      resolvedLastDay == null ||
      resolvedRegime === "none" ||
      (isLiveInProgress && !hasRecordedAfterlife)
    ) {
      liveRunsWithoutAfterlife.add(cleanName);
    } else {
      liveRunsWithoutAfterlife.delete(cleanName);
    }
    const days = Math.max(1, r.committed_days ?? r.days ?? 1);
    const nMatch = /-n(\d+)/i.exec(r.name);
    const agents = typeof r.n === "number" && r.n > 0 ? r.n : nMatch ? Number(nMatch[1]) : undefined;
    const brand = resolveModelBrand(r.model, r.name);
    const fmt = formatRunDisplay({
      name: r.name,
      model: r.model,
      agents,
      seed: r.seed,
      kind: "real",
      days,
    });
    const promptFraming: "standard" | "contrib" =
      r.prompt_framing === "contrib" ||
      (typeof r.rules_sha256 === "string" && r.rules_sha256.startsWith("840d438b")) ||
      /(?:^|-)contrib(?:$|-)/i.test(r.name)
        ? "contrib"
        : "standard";
    if (typeof r.pack === "string" && r.pack.trim()) {
      registerPackedRunUrl(r.base, r.pack.trim());
    }
    real.push({
      id: r.base,
      name: r.name,
      kind: "real",
      agents,
      days,
      status: r.live ? "in progress" : r.status ?? "complete",
      modelId: brand.rawModelId,
      rawModel: r.raw_model ?? r.model ?? brand.rawModelId,
      modelName: brand.modelName,
      labId: brand.labId,
      labName: brand.labName,
      labLogo: resolvePublicUrl(brand.logoUrl),
      labColor: brand.accentHex,
      displayTitle: fmt.title,
      scenario: fmt.scenario,
      seed: r.seed,
      finalScore: typeof r.score === "number" ? Math.round(r.score) : undefined,
      isSmoke: fmt.isSmoke,
      mtime: r.mtime,
      runDate: r.run_date,
      rulesSha: r.rules_sha256,
      fingerprint: r.fingerprint,
      pinStatus: r.pin_status,
      pinId: r.pin_id,
      promptFraming,
      packUrl: typeof r.pack === "string" && r.pack.trim() ? r.pack.trim() : undefined,
      afterlifeLastDay: r.afterlife_valid === false ? null : (r.afterlife_last_day ?? null),
      afterlifeTargetDay: r.afterlife_target_day,
      afterlifeD100: r.afterlife_valid === false ? undefined : (r.afterlife_d100 ?? undefined),
      afterlifeD399: r.afterlife_valid === false ? undefined : (r.afterlife_d399 ?? undefined),
      afterlifeLastScore:
        r.afterlife_valid === false ? undefined : (r.afterlife_last_score ?? r.afterlife_score ?? undefined),
      afterlifeGainD101: r.afterlife_valid === false ? undefined : (r.afterlife_gain_d101 ?? undefined),
      afterlifeGainPreEnd: r.afterlife_valid === false ? undefined : (r.afterlife_gain_pre_end ?? undefined),
      afterlifeEarlyGain: r.afterlife_valid === false ? undefined : (r.afterlife_early_gain ?? undefined),
      afterlifeLateGain: r.afterlife_valid === false ? undefined : (r.afterlife_late_gain ?? undefined),
      afterlifeAccel: r.afterlife_valid === false ? null : (r.afterlife_accel ?? null),
      afterlifeRegime: r.afterlife_valid === false ? "incomplete" : (r.afterlife_regime ?? "none"),
      afterlifeStalled: r.afterlife_valid === false ? false : r.afterlife_stalled,
      afterlifeStallVerified: r.afterlife_valid === false ? false : r.afterlife_stall_verified,
    });
  }
  real.sort((a, b) => {
    // Flagship full runs first (non-smoke -> N=20 -> highest score -> recency), keeping astra-castle-n20-01 top!
    if (a.name === "astra-castle-n20-01") return -1;
    if (b.name === "astra-castle-n20-01") return 1;
    const aSmoke = a.isSmoke ? 1 : 0;
    const bSmoke = b.isSmoke ? 1 : 0;
    if (aSmoke !== bSmoke) return aSmoke - bSmoke;
    const aN = a.agents ?? 0;
    const bN = b.agents ?? 0;
    if (aN !== bN) return bN - aN;
    const aScore = a.finalScore ?? -1;
    const bScore = b.finalScore ?? -1;
    if (aScore !== bScore) return bScore - aScore;
    return (b.mtime ?? 0) - (a.mtime ?? 0) || naturalCompare(a.name, b.name);
  });
  const seenIds = new Set(real.map((r) => r.id));
  const seenNames = new Set(real.map((r) => r.name));
  const uniqueCommunity = community.filter((c) => !seenIds.has(c.id));
  // Only hydrate the 779 KB frozen corpus supplement immediately when `/runs.json` is empty/incomplete (<150 runs),
  // avoiding a 779 KB redundant transfer on cold Explorer boot when the full merged catalog is already present.
  let missingCorpus: RunOption[] = [];
  const shouldFetchCorpus = !liveRefresh && real.length < 150;
  if (shouldFetchCorpus) {
    const corpusDoc = await fetchCorpusDocQuietly();
    if (corpusDoc) {
      const hydrated = hydrateCorpusRuns(corpusDoc);
      if (hydrated.length > 0) {
        missingCorpus = hydrated.filter((c) => !seenNames.has(c.name) && !seenIds.has(c.id));
      }
    }
  }
  if (real.length === 0 && missingCorpus.length > 0) {
    return [...uniqueCommunity, ...missingCorpus, ...SYNTHETIC_RUNS];
  }
  return [...real, ...uniqueCommunity, ...missingCorpus, ...SYNTHETIC_RUNS];
}

/** List all real runs from `/runs.json` plus built-in N=100 & N=37 stress benchmarks. On a fresh clone (`200 []`), hydrates Findings & Archive from `/corpus/eridu-v11-corpus.json`. */
export async function listAvailableRuns(): Promise<RunOption[]> {
  if (!cachedRunsPromise) {
    const p = fetchRunsCatalogUncached(false);
    p.catch(() => {
      if (cachedRunsPromise === p) cachedRunsPromise = null;
    });
    cachedRunsPromise = p;
  }
  return cachedRunsPromise;
}

/** Force-refresh `/runs.json?live=1` to discover newly committed days or newly launched runs without clobbering existing caches on error. */
export async function refreshRunsCatalog(): Promise<RunOption[]> {
  const fresh = await fetchRunsCatalogUncached(true);
  cachedRunsPromise = Promise.resolve(fresh);
  return fresh;
}

/** Choose the best default locally playable run (preferring complete N=20 real runs; skips `corpusOnly` runs cleanly -> `"synthetic:n100"` on fresh clones!). */
export function resolveAutoRunId(runs: readonly RunOption[]): string {
  const playableReal = (r: RunOption) => r.kind === "real" && !isCorpusOnlyRun(r);
  const preferred = [
    (r: RunOption) => playableReal(r) && r.name === "astra63-castle-n20-01",
    (r: RunOption) => playableReal(r) && r.name === "astra-castle-n20-01",
    (r: RunOption) => playableReal(r) && r.name === "sol-castle-n20-01",
    (r: RunOption) => playableReal(r) && !r.isCommunityCity && r.name.includes("n20") && r.days >= 10,
    (r: RunOption) => playableReal(r) && !r.isCommunityCity && r.days >= 5,
    (r: RunOption) => playableReal(r) && Boolean(r.isCommunityCity),
    (r: RunOption) => playableReal(r),
  ];
  for (const pred of preferred) {
    const found = runs.find(pred);
    if (found) return found.id;
  }
  return "synthetic:n100";
}

// ---------------------------------------------------------------- Real Eridu Run -> ResearchDayFrame

const dayFrameCache = new Map<string, ResearchDayFrame>();

export function buildFrameFromRealDay(
  sourceId: string,
  runName: string,
  run: Run,
  day: number,
  snapshot: Snapshot,
  prev: Snapshot | null,
  events: readonly ObserverEvent[],
  prevPostVersions?: Map<string, number> | null,
): ResearchDayFrame {
  const seats = [...run.manifest.seats];

  // Single linear pass over today's events: policy firings, ALL 5 sensing channels, actions, build/upgrade counters,
  // wake causes, compute spend, produced-building tracking (for exact starved status), & real trade cart legs!
  const policyFiredByKey = new Map<string, { count: number; loops: number; outcome: PolicyRecord["outcomeToday"]; reason?: string }>();
  const eventReadsByPolicy = new Map<string, { ownerSeat: string; signalName: string; valueText: string; broken: boolean }[]>();
  const loggedSensingReads: {
    ownerSeat: string;
    label: string;
    readerSeat: string;
    kind: SignalEdgeKind;
    active: boolean;
    broken: boolean;
  }[] = [];
  const wakeCauseBySeat = new Map<string, string>();
  const computeSpentBySeat = new Map<string, number>();
  const actionsBySeat = new Map<string, AgentActionLogItem[]>();
  const pendingBuildsBySeat = new Map<string, number>();
  const pendingUpgradesBySeat = new Map<string, number>();
  const producedBuildingIds = new Set<string>();
  let hasProductionEvents = false;
  const carts: CartTrip[] = [];
  const cartByKey = new Map<string, CartTrip>();
  const postPublishedSeats = new Set<string>();
  const refusalShortageBySeat = new Map<string, Set<string>>();
  const CANONICAL_GOODS = new Set(["grain", "bread", "flax", "cloth", "timber", "furniture", "clay", "bricks", "wine", "coin"]);
  const NON_SHORTAGE_REFUSAL_RE = /needs no more|already (?:complete|full|built|exists|open)|quota|cap\b|maximum|limit reached/i;
  const SHORTAGE_HINT_RE = /insufficient|short|lack|need|missing|not enough|zero|empty|cannot afford|no\s+(?:grain|bread|flax|cloth|timber|furniture|clay|bricks|wine|coin)\b|stock/i;
  const GOOD_WORD_RE = /\b(grain|bread|flax|cloth|timber|furniture|clay|bricks|wine|coin)\b/gi;
  const recordRefusalShortage = (seatId: string, dObj: Record<string, unknown>) => {
    if (!seatId) return;
    const reason = typeof dObj.reason === "string" ? dObj.reason : "";
    if (reason && NON_SHORTAGE_REFUSAL_RE.test(reason)) return;
    const addGood = (g: string) => {
      const norm = g.toLowerCase();
      if (!CANONICAL_GOODS.has(norm)) return;
      let set = refusalShortageBySeat.get(seatId);
      if (!set) { set = new Set(); refusalShortageBySeat.set(seatId, set); }
      set.add(norm);
    };
    const explicitGood = typeof dObj.good === "string" ? dObj.good : typeof dObj.item === "string" ? dObj.item : "";
    if (explicitGood && (!reason || SHORTAGE_HINT_RE.test(reason))) {
      addGood(explicitGood);
    }
    if (reason && SHORTAGE_HINT_RE.test(reason)) {
      let m: RegExpExecArray | null;
      GOOD_WORD_RE.lastIndex = 0;
      while ((m = GOOD_WORD_RE.exec(reason)) !== null) {
        if (m[1]) addGood(m[1]);
      }
    }
  };

  const pushSeatAction = (seat: string, item: AgentActionLogItem) => {
    if (!seat) return;
    let arr = actionsBySeat.get(seat);
    if (!arr) { arr = []; actionsBySeat.set(seat, arr); }
    if (arr.length < 40) arr.push(item);
  };

  const parseLoggedRead = (
    rawRead: Record<string, unknown>,
    readerSeat: string,
  ): { ownerSeat: string; label: string; kind: SignalEdgeKind; valueText: string; active: boolean; broken: boolean } | null => {
    const rawKind = typeof rawRead.kind === "string" ? rawRead.kind.toLowerCase() : "signal";
    const good = typeof rawRead.good === "string" ? rawRead.good : typeof rawRead.item === "string" ? rawRead.item : "";
    const v = rawRead.value;
    const active = v === true || (typeof v === "number" && v > 0) || Boolean(rawRead.rose) || (v !== null && v !== undefined && v !== false && v !== 0);
    const broken = Boolean(rawRead.broken || rawRead.missing || rawRead.error);

    if (rawKind === "listing" || rawKind === "best_listing" || rawKind === "request") {
      const rawOwner = rawRead.seat ?? rawRead.owner ?? rawRead.from ?? rawRead.seller ?? rawRead.target_seat;
      const ownerSeat = normalizeSeatRef(rawOwner, seats, readerSeat);
      if (!ownerSeat || ownerSeat === readerSeat) return null;
      const label = good ? `${rawKind}:${good}` : rawKind;
      return { ownerSeat, label, kind: "market", valueText: valueText(v), active: true, broken };
    }
    if (rawKind === "orders" || rawKind === "first_order" || rawKind === "order") {
      const label = good ? `order:${good}` : rawKind;
      return { ownerSeat: "castle", label, kind: "order", valueText: valueText(v), active: true, broken };
    }
    if (rawKind === "trader_open" || rawKind === "best_trader" || rawKind === "trader") {
      const label = good ? `trader:${good}` : rawKind;
      return { ownerSeat: "harbor", label, kind: "trader", valueText: valueText(v), active: true, broken };
    }

    const rawOwner = rawRead.owner ?? rawRead.seat ?? rawRead.from ?? rawRead.target_seat;
    const rawName = rawRead.name ?? rawRead.signal ?? rawRead.ref ?? rawRead.id;
    const parsed = rawOwner !== undefined && typeof rawName === "string"
      ? parseQualifiedSignalRef(rawOwner, rawName, readerSeat, seats)
      : parseQualifiedSignalRef(rawName, undefined, readerSeat, seats);
    if (!parsed) return null;
    return {
      ownerSeat: parsed.ownerSeat,
      label: parsed.signalName,
      kind: "signal",
      valueText: valueText(v),
      active,
      broken,
    };
  };

  // Sprint 3: Build authoritative per-day policy evidence index (`cause_eid` + `fill_msg_id` + normalized policy IDs)
  const buildingRoleById = new Map<string, string>();
  for (const b of Object.values(snapshot.buildings ?? {})) {
    if (b && typeof b.id === "string" && typeof b.type === "string") {
      buildingRoleById.set(b.id, b.type);
    }
  }
  const policyEvidenceIndex = buildDayPolicyEvidenceIndex(events, seats, day, buildingRoleById);
  const queuedInboxBySeat = countQueuedInboxBySeat(snapshot, seats, day);

  // Order-independent index of policy_fired / policy_evaluated events by eid so transfer resource_flow
  // legs resolve exact multi-policy provenance via cause_eid regardless of event ordering.
  const policyEventByEid = new Map<string, { seat: string; policyId: string; policyName: string }>();
  for (const [eid, rec] of policyEvidenceIndex.firingByEid) {
    policyEventByEid.set(eid, {
      seat: rec.seat,
      policyId: rec.policyId,
      policyName: rec.policyName,
    });
  }

  for (let ei = 0; ei < events.length; ei++) {
    const ev = events[ei]!;
    const evType = ev.type;
    const d = ev.data as unknown as Record<string, unknown>;
    if ((evType as string) === "_eridu_produced_buildings") {
      hasProductionEvents = true;
      const ids = d?.ids;
      if (Array.isArray(ids)) {
        for (const id of ids) {
          if (typeof id === "string") producedBuildingIds.add(id);
        }
      }
      continue;
    }
    if (evType === "resource_flow") {
      const cause = d.cause;
      if (cause === "production") {
        hasProductionEvents = true;
        if (typeof d.qty === "number" && d.qty > 0 && typeof d.building === "string") {
          producedBuildingIds.add(d.building);
        }
        continue;
      }
      if (cause === "consumption" || cause === "upkeep" || cause === "tax") continue;
      // Community exports encode one directed positive flow. The v11 ledger
      // below encodes signed pairs, so only its negative leg creates a cart.
      const directed = d.counterpart == null && typeof d.good === "string" &&
        d.from === ev.seat && typeof d.to === "string";
      const item = directed ? String(d.good) : typeof d.item === "string" ? d.item : "";
      const qty = typeof d.qty === "number" ? d.qty : Number(d.qty ?? 0);
      const seat = ev.seat ?? (typeof d.seat === "string" ? d.seat : "");
      if (!seat || !item || !Number.isFinite(qty) || qty === 0) continue;

      let fromSeat = seat;
      let toSeat = "";
      let toKind: CartTrip["toKind"] = "agent";
      const amount = Math.abs(qty);

      if (directed) {
        if (qty <= 0 || !seats.includes(seat)) continue;
        toSeat = String(d.to);
        if (cause === "sale" && toSeat === "harbor") toKind = "harbor";
        else if ((cause !== "give" && cause !== "take") || !seats.includes(toSeat) || seat === toSeat) continue;
      } else if ((cause === "give" || cause === "take") && qty < 0 && typeof d.counterpart === "string") {
        fromSeat = seat;
        toSeat = d.counterpart;
        toKind = "agent";
      } else if (cause === "escrow_in" && qty < 0) {
        fromSeat = seat;
        toSeat = "castle";
        toKind = "castle";
      } else if (cause === "payout" && qty > 0) {
        fromSeat = "castle";
        toSeat = seat;
        toKind = "agent";
      } else if (cause === "sale" && qty < 0) {
        fromSeat = seat;
        toSeat = "harbor";
        toKind = "harbor";
      } else if (cause === "sale" && qty > 0) {
        fromSeat = "harbor";
        toSeat = seat;
        toKind = "agent";
      } else {
        continue;
      }

      const causeEid = typeof ev.cause_eid === "string" && ev.cause_eid ? ev.cause_eid : undefined;
      const eventId = typeof ev.eid === "string" && ev.eid ? ev.eid : undefined;
      const causedPolicy = causeEid ? policyEventByEid.get(causeEid) : undefined;
      const explicitPolicyIdRaw =
        typeof d.policy === "string" && d.policy
          ? d.policy
          : typeof d.policy_id === "string" && d.policy_id
            ? d.policy_id
            : undefined;
      const explicitPolicyId = explicitPolicyIdRaw ? normalizePolicyId(explicitPolicyIdRaw) : undefined;
      const resolvedPolicyId = causedPolicy?.policyId ?? explicitPolicyId;
      const resolvedPolicyName =
        causedPolicy?.policyName ??
        (typeof d.policy_name === "string" && d.policy_name ? d.policy_name : resolvedPolicyId);
      const resolvedPolicySeat =
        causedPolicy?.seat ||
        (resolvedPolicyId
          ? typeof d.policy_seat === "string" && d.policy_seat
            ? d.policy_seat
            : cause === "take" && toKind === "agent"
              ? toSeat
              : fromSeat !== "castle" && fromSeat !== "harbor"
                ? fromSeat
                : seat
          : undefined);

      const byPolicy = ev.phase === "policies" || Boolean(resolvedPolicyId);
      const byMode: CartTrip["by"] = byPolicy ? "policy" : "hand";
      const fromLabel = fromSeat === "castle" ? "Castle" : fromSeat === "harbor" ? "Harbor" : agentName(fromSeat);
      const targetName = toKind === "castle" ? "Castle" : toKind === "harbor" ? "Harbor" : agentName(toSeat);

      const leg: CartLedgerLeg = {
        qty: amount,
        cause: String(cause),
        ...(eventId ? { eventId } : {}),
        ...(causeEid ? { causeEid } : {}),
        ...(resolvedPolicySeat ? { policySeat: resolvedPolicySeat } : {}),
        ...(resolvedPolicyId ? { policyId: resolvedPolicyId } : {}),
        ...(resolvedPolicyName ? { policyName: resolvedPolicyName } : {}),
      };

      const mergePolicyRef = (target: CartTrip) => {
        if (!resolvedPolicyId || !resolvedPolicySeat) return;
        const refs: CartPolicyRef[] = (target.policyRefs ??= []);
        const refEventId = causeEid ?? eventId;
        const hit = refs.find((r) => r.seat === resolvedPolicySeat && r.policyId === resolvedPolicyId);
        if (hit) {
          hit.qty += amount;
          if (!hit.eventId && refEventId) hit.eventId = refEventId;
          if (hit.policyName === hit.policyId && resolvedPolicyName && resolvedPolicyName !== resolvedPolicyId) {
            hit.policyName = resolvedPolicyName;
          }
        } else {
          refs.push({
            seat: resolvedPolicySeat,
            policyId: resolvedPolicyId,
            policyName: resolvedPolicyName ?? resolvedPolicyId,
            qty: amount,
            ...(refEventId ? { eventId: refEventId } : {}),
          });
        }
        let primary = refs[0]!;
        for (let ri = 1; ri < refs.length; ri++) {
          if (refs[ri]!.qty > primary.qty) primary = refs[ri]!;
        }
        target.policySeat = primary.seat;
        target.policyId = primary.policyId;
        target.policyName = primary.policyName;
      };

      // Sol P0-1 / R3 P1-1 reconciliation: NEVER drop duplicate-key transfers or policy provenance —
      // sum ALL recorded units, count every ledger leg, and retain every contributing policy ref!
      const aggKey = `${fromSeat}|${toSeat}|${item}|${byMode}`;
      const existing = cartByKey.get(aggKey);
      if (existing) {
        existing.qty += amount;
        existing.eventCount = (existing.eventCount ?? 1) + 1;
        (existing.legs ??= []).push(leg);
        mergePolicyRef(existing);
        existing.label = `${fromLabel} → ${targetName}: ${existing.qty} ${item}`;
        continue;
      }

      const trip: CartTrip = {
        id: `d${day}-cart-${carts.length + 1}`,
        day,
        fromSeat,
        toSeat,
        toKind,
        good: item,
        qty: amount,
        by: byMode,
        eventCount: 1,
        legs: [leg],
        label: `${fromLabel} → ${targetName}: ${amount} ${item}`,
      };
      mergePolicyRef(trip);
      cartByKey.set(aggKey, trip);
      carts.push(trip);
      continue;
    }

    const seat = ev.seat ?? (typeof d.seat === "string" ? d.seat : "");
    if (evType === "policy_fired" || evType === "policy_evaluated") {
      const rawPid = typeof d.policy === "string" ? d.policy : typeof d.policy_id === "string" ? d.policy_id : typeof d.id === "string" ? d.id : "";
      const pid = normalizePolicyId(rawPid);
      if (seat && pid) {
        const key = `${seat}|${pid}`;
        const cur = policyFiredByKey.get(key) ?? { count: 0, loops: 0, outcome: "idle" as const };
        const outcomeRaw = typeof d.outcome === "string" ? d.outcome : typeof d.status === "string" ? d.status : "applied";
        const loopsArr = Array.isArray(d.loops) ? d.loops : null;
        const loopPasses = loopsArr
          ? loopsArr.reduce((acc, item) => {
              const rec = item as Record<string, unknown>;
              const p = typeof rec?.iterations === "number" ? rec.iterations : typeof rec?.passes === "number" ? rec.passes : 1;
              return acc + Math.max(0, p);
            }, 0)
          : typeof d.passes === "number"
            ? Math.max(0, d.passes - 1)
            : typeof d.loop_passes === "number"
              ? Math.max(0, d.loop_passes - 1)
              : 0;
        if (ev.type === "policy_fired" || outcomeRaw === "refused" || outcomeRaw === "partial") {
          cur.count += 1;
          cur.loops += loopPasses;
          cur.outcome = outcomeRaw === "refused" ? "refused" : outcomeRaw === "partial" ? "partial" : "applied";
        }
        if (typeof d.reason === "string" && d.reason) cur.reason = d.reason;
        policyFiredByKey.set(key, cur);

        if (ev.type === "policy_fired") {
          const pName = typeof d.name === "string" && d.name ? d.name : pid;
          const isRef = outcomeRaw === "refused";
          if (isRef) recordRefusalShortage(seat, d);
          pushSeatAction(seat, {
            day,
            source: "auto",
            sourceLabel: pName,
            kind: isRef ? "refused" : "other",
            detail: `Policy ${pName} (${outcomeRaw})`,
            reason: typeof d.reason === "string" ? d.reason : undefined,
          });
        }

        if (Array.isArray(d.reads)) {
          for (const raw of d.reads) {
            if (!raw || typeof raw !== "object") continue;
            const parsed = parseLoggedRead(raw as Record<string, unknown>, seat);
            if (!parsed) continue;
            if (parsed.kind === "signal") {
              let list = eventReadsByPolicy.get(key);
              if (!list) { list = []; eventReadsByPolicy.set(key, list); }
              if (!list.some((x) => x.ownerSeat === parsed.ownerSeat && x.signalName === parsed.label)) {
                list.push({
                  ownerSeat: parsed.ownerSeat,
                  signalName: parsed.label,
                  valueText: parsed.valueText,
                  broken: parsed.broken,
                });
              }
            }
            loggedSensingReads.push({
              ownerSeat: parsed.ownerSeat,
              label: parsed.label,
              readerSeat: seat,
              kind: parsed.kind,
              active: ev.type === "policy_fired" || parsed.active || Boolean(d.matched) || parsed.ownerSeat !== seat,
              broken: parsed.broken,
            });
          }
        }
      }
    } else if (ev.type === "signal_evaluated") {
      if (seat && Array.isArray(d.reads)) {
        for (const raw of d.reads) {
          if (!raw || typeof raw !== "object") continue;
          const parsed = parseLoggedRead(raw as Record<string, unknown>, seat);
          if (!parsed) continue;
          loggedSensingReads.push({
            ownerSeat: parsed.ownerSeat,
            label: parsed.label,
            readerSeat: seat,
            kind: parsed.kind,
            active: parsed.active,
            broken: parsed.broken,
          });
        }
      }
    } else if (ev.type === "signal_written") {
      const writer = normalizeSeatRef(d.writer_seat ?? d.writer ?? d.by ?? d.from, seats, seat);
      const sigName = typeof d.name === "string" ? d.name : typeof d.signal === "string" ? d.signal : "signal";
      if (seat && writer && writer !== seat) {
        loggedSensingReads.push({
          ownerSeat: writer,
          label: sigName,
          readerSeat: seat,
          kind: "signal",
          active: true,
          broken: false,
        });
      }
    } else if (ev.type === "library_imported") {
      const author = normalizeSeatRef(d.author ?? d.import_author ?? d.from, seats, seat);
      const entry = typeof d.entry === "string" ? d.entry : typeof d.name === "string" ? d.name : "import";
      if (seat && author && author !== seat) {
        loggedSensingReads.push({
          ownerSeat: author,
          label: entry,
          readerSeat: seat,
          kind: "import",
          active: true,
          broken: false,
        });
      }
    } else if (ev.type === "action_applied" || ev.type === "action_refused") {
      const verb = typeof d.verb === "string" ? d.verb : typeof d.kind === "string" ? d.kind : typeof d.action === "string" ? d.action : "";
      const detail = formatActionDetail(verb, d);
      const isRef = ev.type === "action_refused";
      if (isRef) recordRefusalShortage(seat, d);
      const isAuto = ev.phase === "policies" || Boolean(d.policy);
      const kind = classifyActionLogKind(detail, isRef, verb);
      pushSeatAction(seat, {
        day,
        source: isAuto ? "auto" : "hand",
        sourceLabel: isAuto ? String(d.policy ?? "policy") : "direct",
        kind,
        detail,
        reason: typeof d.reason === "string" ? d.reason : undefined,
      });
      if (!isRef && seat) {
        if (kind === "built") pendingBuildsBySeat.set(seat, (pendingBuildsBySeat.get(seat) ?? 0) + 1);
        else if (kind === "upgraded") pendingUpgradesBySeat.set(seat, (pendingUpgradesBySeat.get(seat) ?? 0) + 1);
      }
    } else if (ev.type === "building_placed") {
      const owner = typeof d.owner === "string" ? d.owner : seat;
      const bType = typeof d.type === "string" ? d.type : "building";
      if (owner) {
        pendingBuildsBySeat.set(owner, (pendingBuildsBySeat.get(owner) ?? 0) + 1);
        pushSeatAction(owner, {
          day,
          source: ev.phase === "policies" ? "auto" : "hand",
          sourceLabel: ev.phase === "policies" ? "policy" : "build",
          kind: "built",
          detail: `Started ${bType}`,
        });
      }
    } else if (ev.type === "building_state_changed") {
      const owner = typeof d.owner === "string" ? d.owner : seat;
      const bType = typeof d.type === "string" ? d.type : "building";
      const toPending = typeof d.pending === "string" ? d.pending : typeof d.to === "string" ? d.to : "";
      if (owner && /upgrade/i.test(toPending)) {
        pendingUpgradesBySeat.set(owner, (pendingUpgradesBySeat.get(owner) ?? 0) + 1);
        pushSeatAction(owner, {
          day,
          source: ev.phase === "policies" ? "auto" : "hand",
          sourceLabel: ev.phase === "policies" ? "policy" : "upgrade",
          kind: "upgraded",
          detail: `Upgrading ${bType}`,
        });
      }
    } else if (ev.type === "wake_scheduled" || ev.type === "wake_gate" || ev.type === "wake_opened") {
      if (ev.type === "wake_gate" && d.woke === false) continue;
      const reason = typeof d.cause === "string" && d.cause
        ? d.cause
        : typeof d.reason === "string" && d.reason
          ? d.reason
          : typeof d.trigger === "string" && d.trigger
            ? d.trigger
            : ev.type === "wake_opened"
              ? "scheduled turn"
              : "wake signal";
      if (seat && !wakeCauseBySeat.has(seat)) wakeCauseBySeat.set(seat, reason);
    } else if (ev.type === "compute_changed") {
      const spent = typeof d.spent === "number" && d.spent > 0
        ? d.spent
        : typeof d.cost === "number" && d.cost > 0
          ? d.cost
          : typeof d.delta === "number" && d.delta < 0
            ? Math.abs(d.delta)
            : 0;
      if (seat && spent > 0) computeSpentBySeat.set(seat, (computeSpentBySeat.get(seat) ?? 0) + spent);
    } else if (ev.type === "post_published") {
      if (seat) postPublishedSeats.add(seat);
    }
  }

  // Pass 1: Collect all defined signals per seat & map ALL 5 sensing edge channels across all seats' policies + logged events
  const signalLookup = new Map<string, MachineSignal>();
  for (const seat of seats) {
    const mach = snapshot.seats[seat]?.auto?.machine;
    if (!mach) continue;
    for (const sig of Object.values(mach.signals ?? {})) {
      signalLookup.set(`${seat}|${sig.name}`, sig);
    }
  }

  const readersBySignal = new Map<string, Set<string>>();
  const signalEdgeMap = new Map<string, { signals: Set<string>; kind: SignalEdgeKind; count: number; active: boolean; broken: boolean }>();

  const registerEdge = (
    ownerSeat: string,
    label: string,
    readerSeat: string,
    kind: SignalEdgeKind = "signal",
    activeOverride = false,
    brokenOverride = false,
  ) => {
    if (kind === "signal") {
      const k = `${ownerSeat}|${label}`;
      let set = readersBySignal.get(k);
      if (!set) { set = new Set(); readersBySignal.set(k, set); }
      set.add(readerSeat);
    }
    if (ownerSeat !== readerSeat) {
      const ek = `${ownerSeat}|${readerSeat}|${kind}`;
      const sigObj = kind === "signal" ? signalLookup.get(`${ownerSeat}|${label}`) : undefined;
      const cur = signalEdgeMap.get(ek) ?? { signals: new Set(), kind, count: 0, active: false, broken: false };
      cur.signals.add(label);
      cur.count += 1;
      if (activeOverride || sigObj?.rose || sigObj?.value === true || (typeof sigObj?.value === "number" && sigObj.value > 0)) {
        cur.active = true;
      }
      if (brokenOverride || sigObj?.broken || sigObj?.import_broken) cur.broken = true;
      signalEdgeMap.set(ek, cur);
    }
  };

  for (const lr of loggedSensingReads) {
    registerEdge(lr.ownerSeat, lr.label, lr.readerSeat, lr.kind, lr.active, lr.broken);
  }

  // Also extract library import author edges & AST market/order/trader sensing refs cleanly
  const collectAstSensing = (node: unknown, selfSeat: string) => {
    if (!Array.isArray(node) || node.length === 0) return;
    const op = typeof node[0] === "string" ? node[0] : "";
    if (op === "listing" || op === "best_listing" || op === "request") {
      const ref = normalizeSeatRef(node[1], seats, selfSeat);
      const good = typeof node[2] === "string" ? node[2] : typeof node[1] === "string" && !ref ? node[1] : "";
      if (ref && ref !== selfSeat) registerEdge(ref, good ? `${op}:${good}` : op, selfSeat, "market", false, false);
    } else if (op === "orders" || op === "first_order") {
      const good = typeof node[1] === "string" ? node[1] : "";
      registerEdge("castle", good ? `order:${good}` : op, selfSeat, "order", false, false);
    } else if (op === "trader_open" || op === "best_trader") {
      const good = typeof node[1] === "string" ? node[1] : "";
      registerEdge("harbor", good ? `trader:${good}` : op, selfSeat, "trader", false, false);
    }
    for (let i = 1; i < node.length; i++) collectAstSensing(node[i], selfSeat);
  };

  for (const seat of seats) {
    const mach = snapshot.seats[seat]?.auto?.machine;
    if (!mach) continue;
    const dummyLookup = (o: string, n: string) => {
      const s = signalLookup.get(`${o}|${n}`);
      return { valueText: valueText(s?.value), broken: Boolean(s?.broken || s?.import_broken) };
    };
    for (const sig of Object.values(mach.signals ?? {})) {
      if (sig.import) {
        const parsedImp = parseQualifiedSignalRef(sig.import_author ?? sig.import, sig.import_author ? sig.name : undefined, seat, seats);
        if (parsedImp && parsedImp.ownerSeat !== seat) {
          registerEdge(parsedImp.ownerSeat, sig.import, seat, "import", true, Boolean(sig.import_broken));
        }
      }
      collectAstSensing(sig.expr, seat);
    }
    for (const p of Object.values(mach.policies ?? {})) {
      if (p.import) {
        const parsedImp = parseQualifiedSignalRef(p.import_author ?? p.import, p.import_author ? p.name : undefined, seat, seats);
        if (parsedImp && parsedImp.ownerSeat !== seat) {
          registerEdge(parsedImp.ownerSeat, p.import, seat, "import", true, Boolean(p.import_broken));
        }
      }
      const inputs: PolicySignalInput[] = [];
      const seen = new Set<string>();
      collectSignalInputs(p.when, seat, seats, inputs, seen, dummyLookup);
      collectSignalInputs(p.do, seat, seats, inputs, seen, dummyLookup);
      collectSignalInputs(p.else, seat, seats, inputs, seen, dummyLookup);
      for (const inp of inputs) registerEdge(inp.ownerSeat, inp.signalName, seat, "signal", false, Boolean(inp.broken));
      collectAstSensing(p.when, seat);
      collectAstSensing(p.do, seat);
      collectAstSensing(p.else, seat);
    }
  }

  const readersListMap = new Map<string, string[]>();
  for (const [k, set] of readersBySignal) readersListMap.set(k, [...set]);

  // Pass 2: Aggregate buildings per seat directly from `snapshot.buildings` (ZERO `dayState` 72k-building replay!)
  const rolesBySeat = new Map<string, Record<BuildingRole, RoleAggregate>>();
  for (const seat of seats) rolesBySeat.set(seat, emptyRoles());
  for (const b of Object.values(snapshot.buildings ?? {})) {
    const rec = rolesBySeat.get(b.owner);
    if (!rec || !isBuildingRole(b.type)) continue;
    const agg = rec[b.type];
    agg.count += 1;
    agg.maxLevel = Math.max(agg.maxLevel, b.level ?? 1);
    if (b.pending) agg.pending += 1;
    const isPassive = b.type === "house" || b.type === "great house" || b.type === "guild hall";
    const isStarved =
      hasProductionEvents &&
      !b.pending &&
      !isPassive &&
      (b.staffed ?? 0) > 0 &&
      !producedBuildingIds.has(b.id);
    if (isStarved) agg.starved += 1;
    else if ((b.staffed ?? 0) > 0 || isPassive) agg.working += 1;
    else agg.idle += 1;
  }

  // Pass 3: Build AgentDistrictData for every seat
  let totalBuildings = 0;
  let awakeCount = 0;
  let asleepCount = 0;
  let totalPolicies = 0;
  let totalFiringsToday = 0;
  let totalRefusalsToday = 0;
  let totalLoopPassesToday = 0;

  const agents: AgentDistrictData[] = seats.map((seat, index) => {
    const snap = snapshot.seats[seat];
    const [q, r] = hexSpiral(index + 1);
    const roles = rolesBySeat.get(seat)!;
    const seatBuildings = BUILDING_ROLES.reduce((s, role) => s + roles[role].count, 0);
    totalBuildings += seatBuildings;

    const auto = snap?.auto;
    const mach = auto?.machine;
    const awake = auto ? Boolean(auto.awake) : true;
    if (awake) awakeCount++;
    else asleepCount++;

    const signals: SignalRecord[] = [];
    if (mach?.signals) {
      for (const sig of Object.values(mach.signals)) {
        const k = `${seat}|${sig.name}`;
        const kindRaw = sig.kind;
        const kind: SignalRecord["kind"] =
          kindRaw === "latch" || kindRaw === "pulse" || kindRaw === "counter" ? kindRaw : "computed";
        const on = sig.value === true || (typeof sig.value === "number" && sig.value > 0);
        signals.push({
          id: sig.id,
          seat,
          name: sig.name,
          kind,
          valueText: valueText(sig.value),
          on,
          rose: Boolean(sig.rose),
          broken: Boolean(sig.broken || sig.import_broken),
          importRef: sig.import,
          readers: readersListMap.get(k) ?? [],
        });
      }
    }

    const pausedSet = new Set(mach?.paused ?? []);
    const orderedIds = mach?.policy_order?.length
      ? mach.policy_order
      : Object.keys(mach?.policies ?? {});
    const policies: PolicyRecord[] = [];
    let seatFirings = 0;
    let seatRefusals = 0;
    let seatLoops = 0;
    let libraryImports = 0;

    for (let oi = 0; oi < orderedIds.length; oi++) {
      const pid = orderedIds[oi]!;
      const normPid = normalizePolicyId(pid);
      const p: MachinePolicy | undefined = mach?.policies?.[pid];
      if (!p) continue;
      if (p.import) libraryImports++;

      const histToday = (mach?.history?.[pid] ?? mach?.history?.[normPid] ?? []).filter((h) => h.day === day);
      const evStats = policyFiredByKey.get(`${seat}|${normPid}`) ?? policyFiredByKey.get(`${seat}|${pid}`);
      const fired = evStats?.count ?? histToday.filter((h) => h.outcome !== "refused").length;
      const refused = evStats?.outcome === "refused"
        ? Math.max(1, evStats.count)
        : histToday.filter((h) => h.outcome === "refused").length;
      const loops = evStats?.loops ?? 0;
      const outcome: PolicyRecord["outcomeToday"] =
        evStats?.outcome ??
        (histToday.at(-1)?.outcome === "refused"
          ? "refused"
          : histToday.at(-1)?.outcome === "partial"
            ? "partial"
            : fired > 0
              ? "applied"
              : "idle");
      const reasonToday = evStats?.reason ?? histToday.at(-1)?.reason;

      seatFirings += fired;
      seatRefusals += refused;
      seatLoops += loops;

      // Sprint 3: Compile raw `when/do/else` S-expr arrays directly into zero-text PolicyCircuit + join verified evidence!
      const rawCircuit = compilePolicyCircuit({
        ownerSeat: seat,
        policyId: normPid,
        orderIndex: oi,
        policy: p,
        seats,
        paused: pausedSet.has(pid) || pausedSet.has(normPid),
      });
      const circuit = attachEvidenceToCircuit(rawCircuit, policyEvidenceIndex, mach, pid, day, seats);

      const words = policyWords(p);
      const inwardSignals: PolicySignalInput[] = [];
      const seenIn = new Set<string>();
      const lookupVal = (o: string, n: string) => {
        const s = signalLookup.get(`${o}|${n}`);
        return { valueText: valueText(s?.value), broken: Boolean(s?.broken || s?.import_broken) };
      };
      collectSignalInputs(p.when, seat, seats, inwardSignals, seenIn, lookupVal);
      collectSignalInputs(p.do, seat, seats, inwardSignals, seenIn, lookupVal);
      collectSignalInputs(p.else, seat, seats, inwardSignals, seenIn, lookupVal);
      const loggedReads =
        eventReadsByPolicy.get(`${seat}|${normPid}`) ??
        eventReadsByPolicy.get(`${seat}|${pid}`) ??
        eventReadsByPolicy.get(`${seat}|${p.name ?? ""}`);
      if (loggedReads) {
        for (const lr of loggedReads) {
          if (!inwardSignals.some((s) => s.ownerSeat === lr.ownerSeat && s.signalName === lr.signalName)) {
            inwardSignals.push({
              ownerSeat: lr.ownerSeat,
              signalName: lr.signalName,
              mode: "sig",
              valueText: lr.valueText,
              broken: lr.broken,
            });
          }
        }
      }

      const outwardBroadcasts: PolicyBroadcast[] = [];
      const actions: PolicyActionItem[] = [];
      collectStepsCircuit(p.do, seat, seats, readersListMap, "do", circuit.evidence, outwardBroadcasts, actions);
      collectStepsCircuit(p.else, seat, seats, readersListMap, "else", circuit.evidence, outwardBroadcasts, actions);

      policies.push({
        id: normPid,
        seat,
        name: p.name || normPid,
        version: p.version ?? 1,
        orderIndex: oi,
        whenText: words.when,
        doText: words.do,
        elseText: words.else,
        importRef: p.import,
        importBroken: p.import_broken,
        paused: pausedSet.has(pid) || pausedSet.has(normPid),
        firedToday: fired,
        refusedToday: refused,
        loopPassesToday: loops,
        outcomeToday: outcome,
        reasonToday,
        inwardSignals,
        outwardBroadcasts,
        actions,
        circuit,
      });
    }

    totalPolicies += policies.length;
    totalFiringsToday += seatFirings;
    totalRefusalsToday += seatRefusals;
    totalLoopPassesToday += seatLoops;

    const rawPost = snap?.post;
    const hasPrevPostRef = prevPostVersions !== null && prevPostVersions !== undefined;
    const prevPostVer = hasPrevPostRef
      ? (prevPostVersions.get(seat) ?? -1)
      : (prev?.seats?.[seat]?.post?.version ?? -1);
    const postUpdatedToday = postPublishedSeats.has(seat)
      || (hasPrevPostRef || prev !== null
        ? (rawPost?.version ?? 1) !== prevPostVer
        : false);
    const postText = typeof rawPost?.text === "string" ? rawPost.text.trim() : "";
    let postReaders: string[] = [];
    if (rawPost?.readers) {
      if (Array.isArray(rawPost.readers)) {
        postReaders = rawPost.readers
          .map((r) => String(r))
          .filter((r) => r !== seat && !/^\d+$/.test(r));
      } else if (typeof rawPost.readers === "object") {
        // `readers` in snapshot is Record<versionStr, seat[]> (includes the author).
        // When keyed by numeric version strings, strictly read ONLY the current version's readers
        // (returning [] if absent) so older version readers or numeric version keys NEVER leak into "Seen by".
        const rSet = new Set<string>();
        const readersObj = rawPost.readers as Record<string, unknown>;
        const readerKeys = Object.keys(readersObj);
        const curVerKey = rawPost.version != null ? String(rawPost.version) : null;
        const looksVersionKeyed =
          readerKeys.length > 0 &&
          (readerKeys.every((k) => /^\d+$/.test(k)) ||
            (curVerKey !== null && /^\d+$/.test(curVerKey) && Object.values(readersObj).some(Array.isArray)));
        if (looksVersionKeyed) {
          const curVerVal = curVerKey ? readersObj[curVerKey] : undefined;
          if (Array.isArray(curVerVal)) {
            for (const x of curVerVal) {
              const s = String(x);
              if (s !== seat && !/^\d+$/.test(s)) rSet.add(s);
            }
          }
        } else {
          for (const [k, val] of Object.entries(readersObj)) {
            if (Array.isArray(val)) {
              for (const x of val) {
                const s = String(x);
                if (s !== seat && !/^\d+$/.test(s)) rSet.add(s);
              }
            } else if (val && k !== seat && !/^\d+$/.test(k)) {
              rSet.add(k);
            }
          }
        }
        postReaders = [...rSet];
      }
    }
    const rawPostExt = rawPost as
      | (typeof rawPost & { day?: unknown; published_day?: unknown; updated_day?: unknown })
      | undefined;
    const rawPubDayCandidate = rawPostExt?.published_day ?? rawPostExt?.updated_day ?? rawPostExt?.day;
    const resolvedPostDay =
      typeof rawPubDayCandidate === "number" && Number.isFinite(rawPubDayCandidate) && rawPubDayCandidate > 0
        ? Math.min(day, Math.round(rawPubDayCandidate))
        : day;
    const boardPost: AgentBoardPost | null = postText
      ? {
          seat,
          displayName: agentName(seat),
          version: rawPost?.version ?? 1,
          text: postText,
          readers: postReaders,
          updatedToday: postUpdatedToday,
          day: resolvedPostDay,
        }
      : null;

    const rawLedger = snap?.ledger;
    const ledger = {
      coin: Math.round(rawLedger?.coin ?? snap?.coin ?? 0),
      debt: Math.round(rawLedger?.debt ?? snap?.debt ?? 0),
      stock: Math.round(rawLedger?.stock ?? 0),
      escrow: Math.round(rawLedger?.escrow ?? 0),
      buildings: Math.round(rawLedger?.buildings ?? 0),
    };

    const identity = deriveIdentity(roles, policies.length);

    // Sprint 7 (v12.1.0): Populate truthful `listedGoods` from `snapshot.seats[seat].listings`
    // and `shortageGoods` from active zero-stock processor consumers + shortage refusals.
    let listedGoods: Partial<Record<string, number>> | undefined;
    if (snap?.listings && typeof snap.listings === "object") {
      const listed: Partial<Record<string, number>> = {};
      for (const [good, entry] of Object.entries(snap.listings)) {
        if (entry && typeof entry.remaining === "number" && entry.remaining > 0) {
          listed[good] = Math.round(entry.remaining);
        }
      }
      listedGoods = listed;
    }

    const stockMap = snap?.stock ?? {};
    const shortageSet = new Set<string>(refusalShortageBySeat.get(seat) ?? []);
    const CONSUMER_INPUT_PAIRS: ReadonlyArray<readonly [BuildingRole, string]> = [
      ["bakery", "grain"],
      ["weavery", "flax"],
      ["joinery", "timber"],
      ["kiln", "clay"],
    ];
    for (const [role, inputGood] of CONSUMER_INPUT_PAIRS) {
      const agg = roles[role];
      if (agg && agg.count > 0 && (agg.working > 0 || agg.starved > 0) && (stockMap[inputGood] ?? 0) <= 0) {
        shortageSet.add(inputGood);
      }
    }
    const shortageGoods = shortageSet.size > 0 ? [...shortageSet] : undefined;

    return {
      seat,
      displayName: agentName(seat),
      index,
      q,
      r,
      colorHex: districtRoofColor(index),
      coin: Math.round(snap?.coin ?? 0),
      wealth: Math.round(snap?.wealth ?? 0),
      workers: snap?.workers ?? 0,
      stock: { ...stockMap },
      awake,
      wakeCause: wakeCauseBySeat.get(seat),
      sleepUntil: auto?.sleep?.until ?? null,
      effort: auto?.effort ?? "medium",
      computeSpentToday: Math.round(computeSpentBySeat.get(seat) ?? 0),
      computeBalance: Math.round(auto?.balance ?? 0),
      roles,
      totalBuildings: seatBuildings,
      guildHallCount: roles["guild hall"].count,
      maxHouseLevel: Math.max(roles.house.maxLevel, roles["great house"].count > 0 ? 4 : 0),
      signals,
      policies,
      policyCount: policies.length,
      firingsToday: seatFirings,
      refusalsToday: seatRefusals,
      loopPassesToday: seatLoops,
      libraryImports,
      specialization: identity.specialization,
      boardPost,
      recentActions: actionsBySeat.get(seat) ?? [],
      pendingBuildsToday: pendingBuildsBySeat.get(seat) ?? 0,
      pendingUpgradesToday: pendingUpgradesBySeat.get(seat) ?? 0,
      archetype: identity.archetype,
      rankTitle: identity.rankTitle,
      ledger,
      policyFiredTodayCount: policyEvidenceIndex.firedCountBySeat.get(seat) ?? 0,
      queuedInboxCount: queuedInboxBySeat.get(seat) ?? 0,
      ...(listedGoods !== undefined ? { listedGoods } : {}),
      ...(shortageGoods !== undefined ? { shortageGoods } : {}),
    };
  });

  // Assign `homeBuildingName` & `homeBuildingKind` matching exact architecture.ts Apex Ziggurat ranking!
  const topApexSet = new Set<number>();
  if (totalBuildings >= 3000) {
    const ranked = agents
      .map((a, idx) => ({ idx, score: a.wealth + a.totalBuildings * 500 }))
      .sort((a, b) => b.score - a.score);
    const maxApex = agents.length >= 12 ? 3 : 1;
    for (let r = 0; r < Math.min(maxApex, ranked.length); r++) topApexSet.add(ranked[r]!.idx);
  }
  for (let i = 0; i < agents.length; i++) {
    const a = agents[i]!;
    const home = deriveHomeBuilding(a.roles, a.totalBuildings, topApexSet.has(i));
    a.homeBuildingName = home.name;
    a.homeBuildingKind = home.kind;
  }

  const signalEdges: SignalEdge[] = [...signalEdgeMap.entries()].map(([key, info]) => {
    const [fromSeat, toSeat] = key.split("|") as [string, string, string];
    return {
      fromSeat,
      toSeat,
      signals: [...info.signals],
      activeToday: info.active,
      broken: info.broken,
      kind: info.kind,
      count: info.count,
    };
  });

  // Pass 5: Real Chat Messages & Board Posts + 100%-Reconciled Settlement Wealth Ledger Totals
  const messages: AgentChatMessage[] = [];
  let messagesTodayCount = 0;
  for (const m of Object.values(snapshot.messages ?? {})) {
    if (!m || typeof m.text !== "string" || m.day > day) continue;
    if (m.day === day) messagesTodayCount++;
    messages.push({
      id: m.id,
      day: m.day,
      from: m.from,
      to: Array.isArray(m.to) ? [...m.to] : [],
      broadcast: Boolean(m.broadcast),
      text: m.text,
      byPolicy: m.source === "policy" || Boolean(m.policy),
      delivery: { ...(m.delivery ?? {}) },
    });
  }
  messages.sort((a, b) => b.day - a.day || naturalCompare(b.id, a.id));

  const boardPosts: AgentBoardPost[] = agents
    .map((a) => a.boardPost)
    .filter((p): p is AgentBoardPost => Boolean(p && p.text));

  const rawCoin = agents.reduce((s, a) => s + (a.ledger?.coin ?? a.coin), 0);
  const rawDebt = agents.reduce((s, a) => s + (a.ledger?.debt ?? 0), 0);
  const rawStock = agents.reduce((s, a) => s + (a.ledger?.stock ?? 0), 0);
  const rawEscrow = agents.reduce((s, a) => s + (a.ledger?.escrow ?? 0), 0);
  const rawBuildings = agents.reduce((s, a) => s + (a.ledger?.buildings ?? 0), 0);
  const rawCompute = Math.round(snapshot.compute_surplus ?? 0);
  const castleBook = Number(snapshot.castle?.book_value ?? 0);
  const monumentsBook = (snapshot.monuments?.built ?? []).reduce(
    (s, m) => s + Number((m as unknown as { book_value?: number }).book_value ?? 0),
    0,
  );
  const publicWorks = Math.round(castleBook + monumentsBook);
  const totalWealth = Math.round(
    typeof snapshot.wealth === "number"
      ? snapshot.wealth
      : rawBuildings + rawStock + rawEscrow + (rawCoin - rawDebt) + publicWorks,
  );

  const ledgerTotals = {
    coin: rawCoin,
    debt: rawDebt,
    stock: rawStock,
    escrow: rawEscrow,
    buildings: rawBuildings,
    computeSurplus: rawCompute,
    publicWorks,
    totalWealth,
  };

  const castle: CastleCoreData = {
    level: snapshot.castle?.level ?? 0,
    monumentsBuilt: (snapshot.monuments?.built ?? []).map((m) => m.kind),
    monumentsInProgress: Object.keys(snapshot.monuments?.projects ?? {}),
    openOrders: Object.values(snapshot.orders ?? {}).filter((o) => o.status === "open").length,
    openTraders: Object.values(snapshot.traders ?? {}).filter((t) => day >= t.open && day <= t.close).length,
  };

  let firstRequestedModel: string | undefined;
  let firstPinStatus: string | undefined;
  if (run.manifest.models && typeof run.manifest.models === "object") {
    for (const mInfo of Object.values(run.manifest.models)) {
      if (mInfo && typeof mInfo.requested === "string" && mInfo.requested.trim()) {
        firstRequestedModel = mInfo.requested.trim();
        if (typeof mInfo.pin_status === "string") firstPinStatus = mInfo.pin_status;
        break;
      }
    }
  }
  const totalDays = Math.max(1, run.manifest.committed_days || run.manifest.days || 1);
  const brand = resolveModelBrand(firstRequestedModel, runName);
  const runFmt = formatRunDisplay({
    name: runName,
    model: firstRequestedModel,
    agents: seats.length,
    seed: run.manifest.seed,
    kind: "real",
    days: totalDays,
  });

  const scoreInt = Math.round(snapshot.score ?? 0);
  // True non-circular Day-0 starting wealth: manifest `start_wealth` if present, else exact Eridu rules endowment (`147` per seat).
  // NEVER derived as `totalWealth - score` so `accountingDelta === 0` is an independent accounting proof!
  const manifestRec = run.manifest as unknown as { start_wealth?: number; initial_wealth?: number };
  const manifestStart =
    typeof manifestRec.start_wealth === "number" && Number.isFinite(manifestRec.start_wealth)
      ? Math.round(manifestRec.start_wealth)
      : typeof manifestRec.initial_wealth === "number" && Number.isFinite(manifestRec.initial_wealth)
        ? Math.round(manifestRec.initial_wealth)
        : null;
  const startWealth = manifestStart ?? seats.length * 147;
  const computeCost = 0;
  const accountingDelta = (totalWealth - startWealth - computeCost) - scoreInt;

  // Extract real recorded Act I milestones from `run.summary` + monument completions!
  const milestones: TimelineMilestone[] = [];
  const summaryRows = Array.isArray(run.summary) ? run.summary : [];
  let hit100k = false;
  let hit1M = false;
  let hit10M = false;
  let peakTradeDay = 0;
  let peakTradeVol = 0;
  for (let si = 0; si < summaryRows.length; si++) {
    const row = summaryRows[si]!;
    if (!hit100k && row.score >= 100_000) {
      hit100k = true;
      milestones.push({
        day: row.day,
        kind: "wealth",
        title: "100k Settlement",
        detail: `Score crossed 100k on Day ${row.day}`,
      });
    }
    if (!hit1M && row.score >= 1_000_000) {
      hit1M = true;
      milestones.push({
        day: row.day,
        kind: "wealth",
        title: "1M Metropolis",
        detail: `Score crossed 1M on Day ${row.day}`,
      });
    }
    if (!hit10M && row.score >= 10_000_000) {
      hit10M = true;
      milestones.push({
        day: row.day,
        kind: "wealth",
        title: "10M Empire",
        detail: `Score crossed 10M on Day ${row.day}`,
      });
    }
    const tradeAct = (row.gives ?? 0) + (row.takes ?? 0);
    if (tradeAct > peakTradeVol) {
      peakTradeVol = tradeAct;
      peakTradeDay = row.day;
    }
  }
  const builtMonuments = snapshot.monuments?.built ?? [];
  for (const mon of builtMonuments) {
    const mDay = (mon as unknown as { day?: number }).day;
    if (typeof mDay === "number" && mDay > 0) {
      const mLabel = mon.kind.replace(/\b\w/g, (c) => c.toUpperCase());
      milestones.push({
        day: mDay,
        kind: "monument",
        title: `${mLabel} Built`,
        detail: `Civic monument ${mLabel} completed on Day ${mDay}`,
      });
    }
  }
  if (peakTradeDay > 0 && peakTradeVol >= 40) {
    milestones.push({
      day: peakTradeDay,
      kind: "policy",
      title: "Peak Trade Surge",
      detail: `${peakTradeVol.toLocaleString("en-US")} automated transfers on Day ${peakTradeDay}`,
    });
  }
  if (castle.level >= 1) {
    const cDay = Math.max(1, Math.min(totalDays, Math.round(totalDays * (castle.level === 3 ? 0.35 : castle.level === 2 ? 0.25 : 0.15))));
    if (!milestones.some((m) => m.kind === "castle")) {
      milestones.push({
        day: cDay,
        kind: "castle",
        title: `Castle Level ${castle.level}`,
        detail: `Sovereign Castle reached Level ${castle.level}`,
      });
    }
  }
  milestones.sort((a, b) => a.day - b.day);

  // Attach any OpenEridu architectural evolution fields present directly on the snapshot.
  const snapExt = snapshot as unknown as {
    blueprints?: BlueprintRecord[];
    towers?: CityTowerPlacement[];
    cityTheme?: OpenEriduTheme | null;
    submission?: CommunitySubmissionMeta | null;
    highestArchitecturalTier?: number;
    urbanCongestionEfficiency?: number;
  };
  const snapBlueprints = Array.isArray(snapExt.blueprints) ? snapExt.blueprints : undefined;
  const snapTowers = Array.isArray(snapExt.towers) ? snapExt.towers : undefined;
  const highestArchitecturalTier =
    typeof snapExt.highestArchitecturalTier === "number" && Number.isFinite(snapExt.highestArchitecturalTier)
      ? snapExt.highestArchitecturalTier
      : snapTowers && snapTowers.length > 0
        ? Math.max(1, ...snapTowers.map((t) => t.tier))
        : undefined;
  const urbanCongestionEfficiency =
    typeof snapExt.urbanCongestionEfficiency === "number" && Number.isFinite(snapExt.urbanCongestionEfficiency)
      ? snapExt.urbanCongestionEfficiency
      : undefined;

  const cityTierLevel = Math.max(
    1,
    Math.min(
      MAX_BUILDING_LEVEL,
      Math.round(
        1 +
          Math.max(0, Math.log10(Math.max(100, scoreInt / 25))) * 1.9 +
          castle.level * 0.55,
      ),
    ),
  );
  const agentMaxLvlBySeat = new Map<string, number>();
  for (let i = 0; i < agents.length; i++) {
    const a = agents[i]!;
    let mLvl = 1;
    for (const r of Object.values(a.roles)) {
      if (r.count > 0 && r.maxLevel > mLvl) mLvl = r.maxLevel;
    }
    agentMaxLvlBySeat.set(a.seat, mLvl);
  }
  for (let ci = 0; ci < carts.length; ci++) {
    const c = carts[ci]!;
    if (c.cartLevel !== undefined) continue;
    const senderLvl = agentMaxLvlBySeat.get(c.fromSeat) ?? 1;
    c.cartLevel = Math.max(
      1,
      Math.min(MAX_CART_LEVEL, Math.round(Math.max(senderLvl, cityTierLevel * 0.85))),
    );
  }

  return {
    frameSchemaVersion: CURRENT_FRAME_SCHEMA_VERSION,
    sourceId,
    runName,
    isSynthetic: false,
    day,
    totalDays,
    agentCount: seats.length,
    score: scoreInt,
    totalBuildings,
    awakeCount,
    asleepCount,
    totalPolicies,
    totalFiringsToday,
    totalRefusalsToday,
    totalLoopPassesToday,
    castle,
    agents,
    signalEdges,
    carts,
    messages,
    messagesTodayCount,
    boardPosts,
    ledgerTotals,
    modelId: brand.rawModelId,
    modelName: brand.modelName,
    labId: brand.labId,
    labName: brand.labName,
    labLogo: brand.logoUrl,
    labColor: brand.accentHex,
    displayTitle: runFmt.title,
    scenario: runFmt.scenario,
    seed: run.manifest.seed,
    pinStatus: firstPinStatus,
    eriduVersion: "v11",
    rulesSha: run.manifest.rules_sha256,
    fingerprint: run.manifest.fingerprint,
    startWealth,
    computeCost,
    accountingDelta,
    eventsLoadError: null,
    milestones,
    cityTierLevel,
    ...(snapBlueprints ? { blueprints: snapBlueprints } : {}),
    ...(snapTowers ? { towers: snapTowers } : {}),
    ...(snapExt.cityTheme !== undefined ? { cityTheme: snapExt.cityTheme } : {}),
    ...(snapExt.submission !== undefined ? { submission: snapExt.submission } : {}),
    ...(highestArchitecturalTier !== undefined ? { highestArchitecturalTier } : {}),
    ...(urbanCongestionEfficiency !== undefined ? { urbanCongestionEfficiency } : {}),
  };
}

// ---------------------------------------------------------------- Realistic Synthetic N=37 & N=100 Benchmark Generator

function hashInt(a: number, b: number, c = 0): number {
  let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

const SYNTH_PROFILES: readonly {
  name: string;
  extractor: BuildingRole;
  workshop: BuildingRole;
  rawGood: string;
  finishedGood: string;
  signalName: string;
}[] = [
  { name: "Farming & Bakery", extractor: "farm", workshop: "bakery", rawGood: "grain", finishedGood: "bread", signalName: "surplus_bread" },
  { name: "Kiln & Bricks", extractor: "clay pit", workshop: "kiln", rawGood: "clay", finishedGood: "bricks", signalName: "surplus_bricks" },
  { name: "Flax & Weavery", extractor: "flax field", workshop: "weavery", rawGood: "flax", finishedGood: "cloth", signalName: "surplus_cloth" },
  { name: "Timber & Joinery", extractor: "woodlot", workshop: "joinery", rawGood: "timber", finishedGood: "furniture", signalName: "surplus_timber" },
  { name: "Winery & Trade", extractor: "farm", workshop: "winery", rawGood: "grain", finishedGood: "wine", signalName: "surplus_wine" },
];

/** Generate a realistic N=37 or N=100 research benchmark day using 100% established Eridu vocabulary & real policy circuits! */
export function generateSyntheticResearchFrame(agentCount: number, day: number): ResearchDayFrame {
  const clampedDay = Math.max(1, Math.min(30, Math.round(day)));
  const seats = Array.from({ length: agentCount }, (_, i) => `S${String(i).padStart(2, "0")}`);
  const progress = clampedDay / 30;

  const agents: AgentDistrictData[] = [];
  const signalEdges: SignalEdge[] = [];
  const carts: CartTrip[] = [];

  let totalBuildings = 0;
  let totalScore = 0;
  let awakeCount = 0;
  let asleepCount = 0;
  let totalPolicies = 0;
  let totalFiringsToday = 0;
  let totalRefusalsToday = 0;
  let totalLoopPassesToday = 0;

  for (let i = 0; i < agentCount; i++) {
    const seat = seats[i]!;
    const [q, r] = hexSpiral(i + 1);
    const h = hashInt(i + 11, clampedDay * 13 + 7, agentCount);
    const prof = SYNTH_PROFILES[i % SYNTH_PROFILES.length]!;
    const growthFactor = 0.55 + ((hashInt(i, 91, 3) % 100) / 100) * 1.15;
    const maturity = Math.min(1.4, progress * growthFactor);

    const roles = emptyRoles();
    const houseCount = Math.max(1, Math.round(2 + maturity * 14));
    const houseLvl = maturity > 0.95 ? 4 : maturity > 0.65 ? 3 : maturity > 0.35 ? 2 : 1;
    roles.house = { role: "house", count: houseCount, maxLevel: houseLvl, working: houseCount, starved: 0, idle: 0, pending: 0 };

    if (maturity > 1.0 && i % 4 === 0) {
      roles["great house"] = { role: "great house", count: 1, maxLevel: 1, working: 1, starved: 0, idle: 0, pending: 0 };
    }

    const extCount = Math.max(1, Math.round(1 + maturity * 6));
    const extLvl = maturity > 0.8 ? 3 : maturity > 0.4 ? 2 : 1;
    roles[prof.extractor] = { role: prof.extractor, count: extCount, maxLevel: extLvl, working: extCount, starved: 0, idle: 0, pending: 0 };

    const wsCount = Math.max(1, Math.round(1 + maturity * 5));
    const wsLvl = maturity > 0.85 ? 3 : maturity > 0.45 ? 2 : 1;
    const starved = i % 9 === 0 ? 1 : 0;
    roles[prof.workshop] = { role: prof.workshop, count: wsCount, maxLevel: wsLvl, working: Math.max(0, wsCount - starved), starved, idle: 0, pending: 0 };

    // Secondary workshop diversity for mature agents
    if (maturity > 0.6) {
      const alt = SYNTH_PROFILES[(i + 2) % SYNTH_PROFILES.length]!;
      roles[alt.workshop].count += 1;
      roles[alt.workshop].maxLevel = Math.max(1, Math.floor(maturity * 2));
      roles[alt.workshop].working += 1;
    }

    const ghCount = maturity > 0.25 ? Math.max(1, Math.round(Math.pow(maturity * 2.4, 2.1))) : 0;
    const ghLvl = ghCount >= 4 ? 3 : ghCount >= 2 ? 2 : ghCount > 0 ? 1 : 0;
    roles["guild hall"] = { role: "guild hall", count: ghCount, maxLevel: ghLvl, working: ghCount, starved: 0, idle: 0, pending: 0 };

    const seatBuildings = BUILDING_ROLES.reduce((s, rl) => s + roles[rl].count, 0);
    totalBuildings += seatBuildings;

    // Realistic awake vs. sleeping ratio (~35% sleeping on compiled programs once mature)
    const awake = maturity < 0.3 || ((i * 7 + clampedDay) % 3 !== 0);
    if (awake) awakeCount++;
    else asleepCount++;

    const partnerIdx = (i + 1 + (i % 3)) % agentCount;
    const partnerSeat = seats[partnerIdx]!;
    const partnerProf = SYNTH_PROFILES[partnerIdx % SYNTH_PROFILES.length]!;
    const upstreamIdx = (i + agentCount - 1) % agentCount;
    const upstreamSeat = seats[upstreamIdx]!;
    const upstreamProf = SYNTH_PROFILES[upstreamIdx % SYNTH_PROFILES.length]!;

    const hasPeer = partnerSeat !== seat;
    const hasUpstream = upstreamSeat !== seat;

    const sigOn = maturity > 0.2;
    const signals: SignalRecord[] = [
      {
        id: `s-${seat}-1`,
        seat,
        name: prof.signalName,
        kind: "computed",
        valueText: sigOn ? "on" : "off",
        on: sigOn,
        rose: clampedDay % 4 === i % 4,
        broken: false,
        readers: hasPeer ? [partnerSeat] : [],
      },
      {
        id: `s-${seat}-2`,
        seat,
        name: `need_${partnerProf.finishedGood}`,
        kind: "latch",
        valueText: i % 5 === 0 ? "off" : "on",
        on: i % 5 !== 0,
        rose: false,
        broken: false,
        readers: hasUpstream ? [upstreamSeat] : [],
      },
    ];

    const pCount = Math.max(1, Math.min(6, Math.round(1 + maturity * 4.2)));
    const policies: PolicyRecord[] = [];
    let seatFirings = 0;
    let seatRefusals = 0;
    let seatLoops = 0;
    let imports = 0;

    for (let pi = 0; pi < pCount; pi++) {
      const pid = `p${pi + 1}`;
      const isTrade = pi === 0;
      const isUpgrade = pi === 1;
      const isClear = pi === 2;
      const fired = maturity > 0.15 ? 1 + (isClear ? Math.floor(maturity * 3) : 0) : 0;
      const refused = pi === pCount - 1 && i % 7 === 0 ? 1 : 0;
      const loops = isClear && ghCount >= 2 ? Math.round(ghCount * 0.8) : 0;
      const imported = pi >= 2 && i % 2 === 0;
      if (imported) imports++;

      seatFirings += fired;
      seatRefusals += refused;
      seatLoops += loops;

      const inwardSignals: PolicySignalInput[] = isTrade
        ? [
            ...(hasUpstream
              ? [
                  {
                    ownerSeat: upstreamSeat,
                    signalName: upstreamProf.signalName,
                    mode: "sig" as const,
                    valueText: "on",
                  },
                ]
              : []),
            {
              ownerSeat: seat,
              signalName: prof.signalName,
              mode: "sig",
              valueText: sigOn ? "on" : "off",
            },
          ]
        : isClear && hasPeer
          ? [{ ownerSeat: partnerSeat, signalName: `need_${prof.finishedGood}`, mode: "sig", valueText: "on" }]
          : [{ ownerSeat: seat, signalName: prof.signalName, mode: "prev", valueText: "on" }];

      const outwardBroadcasts: PolicyBroadcast[] = isTrade
        ? hasPeer
          ? [
              {
                kind: "signal",
                name: prof.signalName,
                targetSeats: [partnerSeat],
                summary: `set ${prof.signalName} to stock(${prof.finishedGood}) > 12`,
              },
            ]
          : []
        : isClear
          ? [
              {
                kind: "pulse",
                name: "cleared_batch",
                targetSeats: [partnerSeat, upstreamSeat].filter((s) => s !== seat),
                summary: "pulse cleared_batch",
              },
            ]
          : [];

      const qty = Math.round(12 + maturity * 45);
      const actions: PolicyActionItem[] = isTrade
        ? [
            ...(hasPeer
              ? [
                  {
                    verb: "give",
                    targetSeat: partnerSeat,
                    good: prof.finishedGood,
                    qty,
                    summary: `give ${agentName(partnerSeat)} ${qty} ${prof.finishedGood}`,
                    executedToday: fired > 0,
                  },
                ]
              : []),
            {
              verb: "sell",
              targetSeat: "harbor",
              good: prof.finishedGood,
              qty: Math.round(qty * 0.5),
              summary: `sell ${Math.round(qty * 0.5)} ${prof.finishedGood} to harbor`,
              executedToday: fired > 0 && i % 3 === 0,
            },
          ]
        : isUpgrade
          ? [
              {
                verb: "upgrade",
                targetSeat: seat,
                targetRole: prof.workshop,
                summary: `upgrade ${prof.workshop}`,
                executedToday: fired > 0,
              },
              {
                verb: "build",
                targetSeat: seat,
                targetRole: "guild hall",
                summary: "build guild hall",
                executedToday: fired > 0 && ghCount > 0,
              },
            ]
          : [
              {
                verb: "deliver",
                targetSeat: "castle",
                good: prof.finishedGood,
                qty: Math.round(qty * 0.6),
                summary: `deliver ${Math.round(qty * 0.6)} ${prof.finishedGood} to castle`,
                executedToday: fired > 0,
              },
            ];

      policies.push({
        id: pid,
        seat,
        name: isTrade ? `ship_${prof.finishedGood}` : isUpgrade ? `expand_${prof.workshop}` : isClear ? `clear_castle_${prof.finishedGood}` : `restock_${prof.rawGood}`,
        version: 1 + Math.floor(maturity * 2),
        orderIndex: pi,
        whenText: isTrade
          ? `${agentName(upstreamSeat)}'s ${upstreamProf.signalName} and its ${prof.finishedGood} > 12`
          : isUpgrade
            ? `its coin ≥ 40 and its ${prof.rawGood} > 15`
            : `${agentName(partnerSeat)}'s need_${prof.finishedGood}`,
        doText: actions.map((a) => a.summary).join("; "),
        elseText: "",
        importRef: imported ? `Agent-1/p${pi + 1}` : undefined,
        paused: false,
        firedToday: fired,
        refusedToday: refused,
        loopPassesToday: loops,
        outcomeToday: refused > 0 ? "refused" : fired > 0 ? "applied" : "idle",
        reasonToday: refused > 0 ? "insufficient stock" : undefined,
        inwardSignals,
        outwardBroadcasts,
        actions,
      });
    }

    totalPolicies += policies.length;
    totalFiringsToday += seatFirings;
    totalRefusalsToday += seatRefusals;
    totalLoopPassesToday += seatLoops;

    const wealth = Math.round(180 + seatBuildings * 95 * (1 + maturity) + ghCount * 420);
    totalScore += wealth;

    const home = deriveHomeBuilding(roles, seatBuildings, i < 3 && maturity > 0.7);
    const synthLedger = {
      coin: Math.round(wealth * 0.34),
      debt: 0,
      stock: Math.round(wealth * 0.22),
      escrow: Math.round(wealth * 0.08),
      buildings: Math.round(wealth * 0.36),
    };
    const synthPost: AgentBoardPost = {
      seat,
      displayName: agentName(seat),
      version: Math.max(1, Math.floor(clampedDay / 5)),
      text: `${prof.name} hub: shipping ${prof.finishedGood} via policy to ${agentName(partnerSeat)} and Castle orders.`,
      readers: [partnerSeat, upstreamSeat],
      updatedToday: clampedDay % 5 === i % 5,
      day: clampedDay,
    };

    const synthIdentity = deriveIdentity(roles, policies.length);

    agents.push({
      seat,
      displayName: agentName(seat),
      index: i,
      q,
      r,
      colorHex: districtRoofColor(i),
      coin: synthLedger.coin,
      wealth,
      workers: Math.round(4 + houseCount * 2.2),
      stock: {
        [prof.rawGood]: Math.round(18 + maturity * 40),
        [prof.finishedGood]: Math.round(14 + maturity * 55),
        timber: 22,
        bricks: 18,
      },
      awake,
      wakeCause: awake && i % 4 === 0 ? `${agentName(upstreamSeat)} / ${upstreamProf.signalName}` : undefined,
      sleepUntil: awake ? null : clampedDay + 3,
      effort: awake ? (i % 3 === 0 ? "high" : "medium") : "low",
      computeSpentToday: awake ? 35 + (h % 45) : 0,
      computeBalance: 1200 + (h % 800),
      roles,
      totalBuildings: seatBuildings,
      guildHallCount: ghCount,
      maxHouseLevel: houseLvl,
      signals,
      policies,
      policyCount: policies.length,
      firingsToday: seatFirings,
      refusalsToday: seatRefusals,
      loopPassesToday: seatLoops,
      libraryImports: imports,
      specialization: synthIdentity.specialization,
      boardPost: synthPost,
      recentActions: [
        {
          day: clampedDay,
          source: "auto",
          sourceLabel: `ship_${prof.finishedGood}`,
          kind: "transfer",
          detail: `Sent ${Math.round(12 + maturity * 45)} ${prof.finishedGood} to ${agentName(partnerSeat)}`,
        },
        ...(i % 3 === 0
          ? [{ day: clampedDay, source: "auto" as const, sourceLabel: `expand_${prof.workshop}`, kind: "upgraded" as const, detail: `Upgraded ${prof.workshop}` }]
          : []),
      ],
      pendingBuildsToday: i % 4 === 0 ? 1 : 0,
      pendingUpgradesToday: i % 3 === 0 ? 1 : 0,
      homeBuildingName: home.name,
      homeBuildingKind: home.kind,
      archetype: synthIdentity.archetype,
      rankTitle: synthIdentity.rankTitle,
      ledger: synthLedger,
    });

    // Signal edge from upstream to this agent + market/castle/harbor sensing edges
    signalEdges.push({
      fromSeat: upstreamSeat,
      toSeat: seat,
      signals: [upstreamProf.signalName],
      activeToday: sigOn,
      broken: false,
      kind: "signal",
      count: 1,
    });
    if (i % 2 === 0) {
      signalEdges.push({
        fromSeat: partnerSeat,
        toSeat: seat,
        signals: [`listing:${partnerProf.finishedGood}`],
        activeToday: true,
        broken: false,
        kind: "market",
        count: 1,
      });
    }
    if (i % 4 === 0) {
      signalEdges.push({
        fromSeat: "castle",
        toSeat: seat,
        signals: [`order:${prof.finishedGood}`],
        activeToday: true,
        broken: false,
        kind: "order",
        count: 1,
      });
    }
    if (i % 5 === 0) {
      signalEdges.push({
        fromSeat: "harbor",
        toSeat: seat,
        signals: [`trader:${prof.finishedGood}`],
        activeToday: true,
        broken: false,
        kind: "trader",
        count: 1,
      });
    }

    // Real road-bound cart trips (capped cleanly to keep N=100 smooth!)
    const synthCartLvl = Math.max(1, Math.min(MAX_CART_LEVEL, Math.round(1 + maturity * 7)));
    if (carts.length < Math.min(150, agentCount * 2)) {
      const qty = Math.round(12 + maturity * 45);
      carts.push({
        id: `d${clampedDay}-cart-${seat}-trade`,
        day: clampedDay,
        fromSeat: seat,
        toSeat: partnerSeat,
        toKind: "agent",
        good: prof.finishedGood,
        qty,
        by: "policy",
        policyId: "p1",
        policyName: `ship_${prof.finishedGood}`,
        cartLevel: synthCartLvl,
        label: `${agentName(seat)} → ${agentName(partnerSeat)}: ${qty} ${prof.finishedGood}`,
      });
      if (i % 3 === 0) {
        carts.push({
          id: `d${clampedDay}-cart-${seat}-castle`,
          day: clampedDay,
          fromSeat: seat,
          toSeat: i % 6 === 0 ? "harbor" : "castle",
          toKind: i % 6 === 0 ? "harbor" : "castle",
          good: prof.finishedGood,
          qty: Math.round(qty * 0.6),
          by: i % 2 === 0 ? "policy" : "hand",
          policyId: i % 2 === 0 ? "p3" : undefined,
          policyName: i % 2 === 0 ? `clear_castle_${prof.finishedGood}` : undefined,
          cartLevel: synthCartLvl,
          label: `${agentName(seat)} → ${i % 6 === 0 ? "Harbor" : "Castle"}: ${Math.round(qty * 0.6)} ${prof.finishedGood}`,
        });
      }
    }
  }

  const synthMessages: AgentChatMessage[] = agents.slice(0, Math.min(8, agents.length)).map((a, idx) => {
    const target = agents[(idx + 1) % agents.length]!;
    return {
      id: `synth-m-${clampedDay}-${idx}`,
      day: clampedDay,
      from: a.seat,
      to: idx % 3 === 0 ? [] : [target.seat],
      broadcast: idx % 3 === 0,
      text: idx % 3 === 0
        ? `Day ${clampedDay}: ${a.specialization} surplus online; open to guild swaps.`
        : `Sending next ${SYNTH_PROFILES[idx % SYNTH_PROFILES.length]!.finishedGood} convoy via warehouse policy.`,
      byPolicy: idx % 2 === 0,
      delivery: idx % 3 === 0 ? {} : { [target.seat]: "proved" },
    };
  });

  const synthBoardPosts: AgentBoardPost[] = agents
    .map((a) => a.boardPost)
    .filter((p): p is AgentBoardPost => Boolean(p));

  const sCoin = agents.reduce((s, a) => s + (a.ledger?.coin ?? a.coin), 0);
  const sStock = agents.reduce((s, a) => s + (a.ledger?.stock ?? 0), 0);
  const sEscrow = agents.reduce((s, a) => s + (a.ledger?.escrow ?? 0), 0);
  const sBuildings = agents.reduce((s, a) => s + (a.ledger?.buildings ?? 0), 0);
  const sCompute = Math.round(agents.length * 420);
  const sPublicWorks = Math.max(Math.round(agents.length * 1800), totalScore - (sBuildings + sStock + sEscrow + sCoin));
  const sTotalWealth = sBuildings + sStock + sEscrow + sCoin + sPublicWorks;

  const synthRunName = `Synthetic N=${agentCount} Benchmark`;
  const synthBrand = resolveModelBrand("synthetic", synthRunName);
  const synthFmt = formatRunDisplay({
    name: synthRunName,
    model: "synthetic",
    agents: agentCount,
    kind: "synthetic",
    days: 30,
  });

  return {
    sourceId: `synthetic:n${agentCount}`,
    runName: synthRunName,
    isSynthetic: true,
    day: clampedDay,
    totalDays: 30,
    agentCount,
    score: Math.max(0, sTotalWealth - agents.length * 147),
    totalBuildings,
    awakeCount,
    asleepCount,
    totalPolicies,
    totalFiringsToday,
    totalRefusalsToday,
    totalLoopPassesToday,
    castle: {
      level: clampedDay >= 15 ? 2 : clampedDay >= 6 ? 1 : 0,
      monumentsBuilt: clampedDay >= 20 ? ["market", "tavern", "town hall", "church", "watchtower"] : clampedDay >= 10 ? ["market", "tavern", "watchtower"] : ["market"],
      monumentsInProgress: clampedDay >= 20 ? ["temple"] : ["town hall"],
      openOrders: 6,
      openTraders: 2,
    },
    agents,
    signalEdges,
    carts,
    messages: synthMessages,
    messagesTodayCount: synthMessages.length,
    boardPosts: synthBoardPosts,
    ledgerTotals: {
      coin: sCoin,
      debt: 0,
      stock: sStock,
      escrow: sEscrow,
      buildings: sBuildings,
      computeSurplus: sCompute,
      publicWorks: sPublicWorks,
      totalWealth: sTotalWealth,
    },
    modelId: synthBrand.rawModelId,
    modelName: synthBrand.modelName,
    labId: synthBrand.labId,
    labName: synthBrand.labName,
    labLogo: synthBrand.logoUrl,
    labColor: synthBrand.accentHex,
    displayTitle: synthFmt.title,
    scenario: synthFmt.scenario,
    eriduVersion: "v11",
    startWealth: agents.length * 147,
    computeCost: 0,
    accountingDelta: 0,
    eventsLoadError: null,
    cityTierLevel: Math.max(1, Math.min(MAX_BUILDING_LEVEL, Math.round(1 + progress * 7))),
  };
}

/**
 * Deterministic generator for the flagship Handcrafted Classic ERiDU L1–L${MAX_BUILDING_LEVEL} Showcase City (`synthetic:max-eridu` — Eridu Grand Metropolis):
 *   - Days 96..100: 100% maxed-out Classic ERiDU apex metropolis (~380 total buildings across 12 thriving awake districts
 *     covering all 12 handcrafted roles at L${MAX_BUILDING_LEVEL}, Sovereign Citadel, L10 carts & steam-trams, all 6 civic monuments built).
 *   - Days 1..95: Smoothly evolves L1 -> L${MAX_BUILDING_LEVEL},
 *     scaling building levels, counts, castle level, cart level, and 4-level road surfacing so scrubbing Day 1 -> Day 100
 *     plays the entire handcrafted Classic ERiDU civilization evolution!
 */
export function generateClassicMaxCityFrame(requestedDay = 100): ResearchDayFrame {
  const agentCount = 12;
  const totalDays = 100;
  const clampedDay = requestedDay <= 0 ? totalDays : Math.max(1, Math.min(totalDays, Math.round(requestedDay)));
  const dayT = (clampedDay - 1) / Math.max(1, totalDays - 1);
  // Real Day 1 -> Day 100 leveling evolution: Days 96..100 are 100% maxed out at MAX_BUILDING_LEVEL; Days 1..95 evolve smoothly L1 -> MAX_BUILDING_LEVEL!
  const eraLevel =
    clampedDay >= 96
      ? MAX_BUILDING_LEVEL
      : Math.min(MAX_BUILDING_LEVEL, 1 + Math.floor(((clampedDay - 1) / 94) * (MAX_BUILDING_LEVEL - 1)));
  const eraGrowth = (eraLevel - 1) / Math.max(1, MAX_BUILDING_LEVEL - 1);

  const agents: AgentDistrictData[] = [];
  const signalEdges: SignalEdge[] = [];
  const carts: CartTrip[] = [];
  const commodities = ["grain", "bread", "bricks", "timber", "cloth", "wine"] as const;

  let totalBuildings = 0;
  let awakeCount = 0;
  const asleepCount = 0;
  let totalPolicies = 0;
  let totalFiringsToday = 0;
  let totalLoopPassesToday = 0;

  // Monotonic city score scaling smoothly from Day 1 (~18k founding) -> Day 50 (~152k mid-rise) -> Day 100 (~324k L10 apex)
  const targetCityScore = Math.round(18_000 + Math.pow(dayT, 1.18) * 306_000);
  const startWealth = agentCount * 147;

  // 4-Level Era-Aware Road Progression: L1–L3 Country Lane -> L4–L6 Travertine -> L7–L8 Basalt Bronze -> L9–L10 Brass Rails
  const resolvedRoadForEra: Exclude<RoadAppearanceId, "auto"> =
    eraLevel <= 3
      ? "earth_cobble"
      : eraLevel <= 6
        ? "travertine_avenue"
        : eraLevel <= 8
          ? "basalt_bastion"
          : "lapis_tramway";

  for (let i = 0; i < agentCount; i++) {
    const seat = `Agent-${i + 1}`;
    const [q, r] = hexSpiral(i + 1);
    const prof = SYNTH_PROFILES[i % SYNTH_PROFILES.length]!;
    const partnerIdx = (i + 1) % agentCount;
    const partnerSeat = `Agent-${partnerIdx + 1}`;
    const upstreamIdx = (i + agentCount - 1) % agentCount;
    const upstreamSeat = `Agent-${upstreamIdx + 1}`;
    const upstreamProf = SYNTH_PROFILES[upstreamIdx % SYNTH_PROFILES.length]!;
    const h = ((i + 1) * 199 + clampedDay * 17 + 29 * 13) % 997;

    // Dense Classic ERiDU metropolis (~630 total buildings / ~52 per district at Days 96..100, evolving organically from Day 1 L1!)
    // Ensure each district's primary specialty (`prof.workshop` + `prof.extractor`) leads its counts truthfully.
    const roles = {} as Record<BuildingRole, RoleAggregate>;
    for (const role of BUILDING_ROLES) {
      let maxCount = 1;
      let unlockEra = 1;
      if (role === "house") {
        maxCount = 18 + (i % 4);
        unlockEra = 1;
      } else if (role === "great house") {
        maxCount = 5 + (i % 2);
        unlockEra = 3;
      } else if (role === "guild hall") {
        maxCount = 3 + (i % 3 === 0 ? 1 : 0);
        unlockEra = 2;
      } else if (role === prof.workshop) {
        maxCount = 5;
        unlockEra = 1;
      } else if (role === prof.extractor) {
        maxCount = 4;
        unlockEra = 1;
      } else if (role === "farm" || role === "flax field" || role === "clay pit" || role === "woodlot") {
        maxCount = 2 + ((i + role.length) % 2);
        unlockEra = 2;
      } else {
        // Secondary workshops: present cleanly at mid/max eras, always strictly < primary workshop count
        maxCount = 2;
        unlockEra = 4;
      }
      const count =
        eraLevel >= MAX_BUILDING_LEVEL
          ? maxCount
          : eraLevel < unlockEra
            ? 0
            : Math.max(1, Math.round(1 + eraGrowth * (maxCount - 1)));
      roles[role] = {
        role,
        count,
        maxLevel: count > 0 ? eraLevel : 0,
        working: count,
        starved: 0,
        idle: 0,
        pending: 0,
      };
    }
    const seatBuildings = Object.values(roles).reduce((s, x) => s + x.count, 0);
    totalBuildings += seatBuildings;

    // All 12 showcase districts stay actively awake (eliminating contradictory ASLEEP badges next to Working buildings!)
    const awake = true;
    awakeCount++;

    const signals: SignalRecord[] = [
      {
        id: `${seat}:${prof.signalName}`,
        seat,
        name: prof.signalName,
        kind: "computed",
        valueText: `${24 + (h % 36)}`,
        on: true,
        rose: clampedDay % 4 === i % 4,
        broken: false,
        readers: [partnerSeat, "castle"],
      },
      {
        id: `${seat}:guild_surplus_ok`,
        seat,
        name: "guild_surplus_ok",
        kind: "latch",
        valueText: "100%",
        on: true,
        rose: false,
        broken: false,
        readers: [partnerSeat, upstreamSeat].filter((s) => s !== seat),
      },
    ];

    const policies: PolicyRecord[] = [
      {
        id: `${seat}:p1`,
        seat,
        name: `dispatch_${prof.finishedGood}_convoy`,
        version: 4,
        orderIndex: 0,
        whenText: `${agentName(upstreamSeat)}'s ${upstreamProf.signalName} and its ${prof.finishedGood} >= 20`,
        doText: `give ${agentName(partnerSeat)} ${30 + (i % 15)} ${prof.finishedGood}`,
        elseText: "",
        paused: false,
        firedToday: 3 + (i % 3),
        refusedToday: 0,
        loopPassesToday: 1,
        outcomeToday: "applied",
        inwardSignals:
          upstreamSeat !== seat
            ? [
                {
                  ownerSeat: upstreamSeat,
                  signalName: upstreamProf.signalName,
                  mode: "sig",
                  valueText: "true",
                },
              ]
            : [],
        outwardBroadcasts:
          partnerSeat !== seat
            ? [
                {
                  kind: "signal",
                  name: prof.signalName,
                  targetSeats: [partnerSeat],
                  summary: `Broadcast ${prof.signalName} to ${agentName(partnerSeat)}`,
                },
              ]
            : [],
        actions:
          partnerSeat !== seat
            ? [
                {
                  verb: "give",
                  targetSeat: partnerSeat,
                  good: prof.finishedGood,
                  qty: 30 + (i % 15),
                  summary: `give ${agentName(partnerSeat)} ${30 + (i % 15)} ${prof.finishedGood}`,
                  executedToday: true,
                },
              ]
            : [
                {
                  verb: "sell",
                  targetSeat: "harbor",
                  good: prof.finishedGood,
                  qty: 30 + (i % 15),
                  summary: `sell ${30 + (i % 15)} ${prof.finishedGood} to harbor`,
                  executedToday: true,
                },
              ],
      },
      {
        id: `${seat}:p2`,
        seat,
        name: `supply_eridu_citadel`,
        version: 3,
        orderIndex: 1,
        whenText: `its ${prof.finishedGood} >= 15`,
        doText: `deliver ${18 + (i % 10)} ${prof.finishedGood} to castle`,
        elseText: "",
        paused: false,
        firedToday: 2,
        refusedToday: 0,
        loopPassesToday: 0,
        outcomeToday: "applied",
        inwardSignals: [],
        outwardBroadcasts: [],
        actions: [
          {
            verb: "deliver",
            targetSeat: "castle",
            good: prof.finishedGood,
            qty: 18 + (i % 10),
            summary: `deliver ${18 + (i % 10)} ${prof.finishedGood} to castle`,
            executedToday: true,
          },
        ],
      },
    ];
    totalPolicies += policies.length;
    totalFiringsToday += policies.reduce((s, p) => s + p.firedToday, 0);
    totalLoopPassesToday += policies.reduce((s, p) => s + p.loopPassesToday, 0);

    const share = (0.88 + (i % 4) * 0.08) / agentCount;
    const wealth = Math.round((targetCityScore + startWealth) * 0.78 * share);
    const seatLedger = {
      coin: Math.round(wealth * 0.30),
      debt: 0,
      stock: Math.round(wealth * 0.22),
      escrow: Math.round(wealth * 0.06),
      buildings: wealth - Math.round(wealth * 0.30) - Math.round(wealth * 0.22) - Math.round(wealth * 0.06),
    };
    const identity = deriveIdentity(roles, policies.length);

    agents.push({
      seat,
      displayName: agentName(seat),
      index: i,
      q,
      r,
      colorHex: districtRoofColor(i),
      coin: seatLedger.coin,
      wealth,
      workers: 36 + (i % 10) * 3,
      stock: {
        grain: 42 + (i % 14),
        bread: 38 + (i % 12),
        bricks: 55 + (i % 18),
        timber: 48 + (i % 16),
        cloth: 34 + (i % 12),
        wine: 32 + (i % 10),
      },
      awake,
      wakeCause: "Eridu Citadel guild cadence",
      sleepUntil: null,
      effort: "high",
      computeSpentToday: 42 + (i % 16),
      computeBalance: 2400 + i * 95,
      roles,
      totalBuildings: seatBuildings,
      guildHallCount: roles["guild hall"].count,
      maxHouseLevel: eraLevel,
      signals,
      policies,
      policyCount: policies.length,
      firingsToday: policies.reduce((s, p) => s + p.firedToday, 0),
      refusalsToday: 0,
      loopPassesToday: 1,
      libraryImports: 1,
      specialization: prof.name,
      boardPost: null,
      recentActions: [
        {
          day: clampedDay,
          source: "auto",
          sourceLabel: `dispatch_${prof.finishedGood}_convoy`,
          kind: "transfer",
          detail: `Dispatched L${eraLevel} convoy with ${30 + (i % 15)} ${prof.finishedGood} to ${agentName(partnerSeat)}`,
        },
      ],
      pendingBuildsToday: 0,
      pendingUpgradesToday: 0,
      homeBuildingName: `L${eraLevel} Classic Eridu Guild Hall`,
      homeBuildingKind: eraLevel >= 7 ? "citadel" : eraLevel >= 4 ? "guild" : "house",
      archetype: identity.archetype,
      rankTitle: identity.rankTitle,
      ledger: seatLedger,
    });

    signalEdges.push({
      fromSeat: upstreamSeat,
      toSeat: seat,
      signals: [upstreamProf.signalName],
      activeToday: true,
      broken: false,
      kind: "signal",
      count: 1,
    });
    signalEdges.push({
      fromSeat: "castle",
      toSeat: seat,
      signals: [`order:${prof.finishedGood}`],
      activeToday: true,
      broken: false,
      kind: "order",
      count: 1,
    });

    // Lively era-leveled convoys (`cartLevel = eraLevel`) covering ALL 6 commodities!
    const primaryGood = commodities[i % commodities.length]!;
    const secondaryGood = commodities[(i + 2) % commodities.length]!;
    const qty1 = Math.round((10 + eraGrowth * 22) + (i % 14));
    carts.push({
      id: `max-eridu-d${clampedDay}-${seat}-peer`,
      day: clampedDay,
      fromSeat: seat,
      toSeat: partnerSeat,
      toKind: "agent",
      good: primaryGood,
      qty: qty1,
      by: "policy",
      policyId: `${seat}:p1`,
      policyName: `dispatch_${prof.finishedGood}_convoy`,
      cartLevel: eraLevel,
      label: `${agentName(seat)} → ${agentName(partnerSeat)}: ${qty1} ${primaryGood} (L${eraLevel})`,
    });
    const toHarbor = i % 2 === 0;
    const qty2 = Math.round((8 + eraGrowth * 16) + (i % 10));
    carts.push({
      id: `max-eridu-d${clampedDay}-${seat}-${toHarbor ? "harbor" : "castle"}`,
      day: clampedDay,
      fromSeat: seat,
      toSeat: toHarbor ? "harbor" : "castle",
      toKind: toHarbor ? "harbor" : "castle",
      good: secondaryGood,
      qty: qty2,
      by: toHarbor ? "hand" : "policy",
      policyId: toHarbor ? undefined : `${seat}:p2`,
      policyName: toHarbor ? undefined : "supply_eridu_citadel",
      cartLevel: eraLevel,
      label: `${agentName(seat)} → ${toHarbor ? "Harbor" : "Eridu Citadel"}: ${qty2} ${secondaryGood} (L${eraLevel})`,
    });
  }

  const sCoin = agents.reduce((s, a) => s + (a.ledger?.coin ?? a.coin), 0);
  const sStock = agents.reduce((s, a) => s + (a.ledger?.stock ?? 0), 0);
  const sEscrow = agents.reduce((s, a) => s + (a.ledger?.escrow ?? 0), 0);
  const sBuildings = agents.reduce((s, a) => s + (a.ledger?.buildings ?? 0), 0);
  const sTotalWealth = targetCityScore + startWealth;
  const sPublicWorks = Math.max(0, sTotalWealth - (sCoin + sStock + sEscrow + sBuildings));

  const unlockedMonuments =
    eraLevel >= 8
      ? ["market", "tavern", "town hall", "church", "temple", "watchtower"]
      : eraLevel >= 5
        ? ["market", "tavern", "town hall", "watchtower"]
        : eraLevel >= 3
          ? ["market", "tavern"]
          : ["market"];

  return {
    sourceId: CLASSIC_MAXED_CITY_ID,
    runName: CLASSIC_MAXED_CITY_NAME,
    isSynthetic: true,
    day: clampedDay,
    totalDays,
    agentCount,
    score: targetCityScore,
    totalBuildings,
    awakeCount,
    asleepCount,
    totalPolicies,
    totalFiringsToday,
    totalRefusalsToday: 0,
    totalLoopPassesToday,
    castle: {
      level: eraLevel,
      monumentsBuilt: unlockedMonuments,
      monumentsInProgress: [],
      openOrders: 4 + eraLevel,
      openTraders: Math.max(2, Math.round(eraLevel * 0.6)),
    },
    agents,
    signalEdges,
    carts,
    messages: [],
    messagesTodayCount: 0,
    boardPosts: [],
    ledgerTotals: {
      coin: sCoin,
      debt: 0,
      stock: sStock,
      escrow: sEscrow,
      buildings: sBuildings,
      computeSurplus: agentCount * (180 + eraLevel * 67),
      publicWorks: sPublicWorks,
      totalWealth: sTotalWealth,
    },
    modelId: "classic-eridu-metropolis",
    modelName: CLASSIC_MAXED_CITY_NAME,
    labId: "synthetic",
    labName: eraLevel >= MAX_BUILDING_LEVEL ? `Classic Eridu · L${MAX_BUILDING_LEVEL} Max` : `Classic Eridu · L${eraLevel}`,
    labLogo: resolvePublicUrl("/brand/eridu-sunburst-128.png"),
    labColor: "#d4a44e",
    displayTitle: CLASSIC_MAXED_CITY_NAME,
    scenario: `12 districts · L${eraLevel}${eraLevel >= MAX_BUILDING_LEVEL ? " Max" : ""}`,
    eriduVersion: "v11",
    startWealth,
    computeCost: 0,
    accountingDelta: 0,
    eventsLoadError: null,
    defaultRoadAppearance: resolvedRoadForEra,
    cityTierLevel: eraLevel,
    highestArchitecturalTier: eraLevel,
    milestones: [
      { day: 1, kind: "castle", title: "Eridu Citadel Founded", detail: "Founding homesteads, granaries & sunlit country lanes" },
      { day: 50, kind: "policy", title: "Civic Mid-Rise Era", detail: "Terraced Mediterranean blocks, travertine avenues & boiler carts" },
      { day: 100, kind: "wealth", title: "Eridu Grand Metropolis", detail: `Handcrafted L${MAX_BUILDING_LEVEL} residences, guild basilicas, Sovereign Citadel & brass tramways` },
    ],
  };
}

/**
 * Dedicated All-Monuments Imperial Showcase (`synthetic:imperial-monuments-showcase`):
 *   - Score = 12,000,000,000 (12B) unlocking ALL 8 Order-of-Magnitude Roman Monuments simultaneously
 *     (Triumphal Arch, Marble Temple, Roman Theatre, Imperial Baths, Colosseum, Palatine Forum, Grand Port, Hippodrome).
 *   - `isSynthetic: false` with 36 daily harbor convoys so Stage 6 Imperial Emporium Harbor Basin,
 *     all 6 Monument Specialist Walkers, and Hippodrome Racing Chariots run live on Day 100!
 */
export function generateImperialMonumentsShowcaseFrame(requestedDay = 100): ResearchDayFrame {
  const clampedDay = requestedDay <= 0 ? 100 : Math.max(1, Math.min(100, Math.round(requestedDay)));
  const base = generateClassicMaxCityFrame(100);
  const score = 12_000_000_000;
  const commodities = ["grain", "bread", "bricks", "timber", "cloth", "wine"] as const;
  const extraHarborCarts: CartTrip[] = [];
  for (let i = 0; i < base.agents.length; i++) {
    const seat = base.agents[i]!.seat;
    for (let k = 0; k < 3; k++) {
      const good = commodities[(i + k) % commodities.length]!;
      extraHarborCarts.push({
        id: `imperial-showcase-d${clampedDay}-${seat}-port-${k}`,
        day: clampedDay,
        fromSeat: seat,
        toSeat: "harbor",
        toKind: "harbor",
        good,
        qty: 42 + ((i * 7 + k * 11) % 24),
        by: "policy",
        policyId: `${seat}:port-${k}`,
        policyName: `imperial_port_export_${good}`,
        cartLevel: MAX_CART_LEVEL,
        label: `${agentName(seat)} → Grand Port: ${good} (Imperial Fleet)`,
      });
    }
  }
  return {
    ...base,
    sourceId: IMPERIAL_MONUMENTS_SHOWCASE_ID,
    runName: IMPERIAL_MONUMENTS_SHOWCASE_NAME,
    displayTitle: IMPERIAL_MONUMENTS_SHOWCASE_NAME,
    modelId: "imperial-monuments-showcase",
    modelName: IMPERIAL_MONUMENTS_SHOWCASE_NAME,
    labName: "Imperial Showcase · All 8 Wonders",
    scenario: "12B Score · All 8 Monuments · Stage 6 Port",
    isSynthetic: false,
    day: clampedDay,
    score,
    castle: {
      ...base.castle,
      level: MAX_BUILDING_LEVEL,
      monumentsBuilt: ["market", "tavern", "town hall", "church", "temple", "watchtower"],
      monumentsInProgress: [],
    },
    carts: [...base.carts, ...extraHarborCarts],
    ledgerTotals: base.ledgerTotals
      ? {
          ...base.ledgerTotals,
          publicWorks: Math.max(base.ledgerTotals.publicWorks, score * 0.62),
          totalWealth: score + (base.startWealth ?? 0),
        }
      : undefined,
    defaultRoadAppearance: "travertine_avenue",
    cityTierLevel: MAX_BUILDING_LEVEL,
    highestArchitecturalTier: MAX_BUILDING_LEVEL,
    milestones: [
      { day: 1, kind: "castle", title: "Imperial Capital Showcase", detail: "All 8 Order-of-Magnitude Monuments & Stage 6 Harbor Basin active" },
      { day: 100, kind: "wealth", title: "12B Imperial Apex", detail: "Triumphal Arch, Marble Temple, Theatre, Imperial Baths, Colosseum, Palatine Forum, Grand Port & Hippodrome" },
    ],
  };
}

/** Backward-compatible alias routing any legacy maxed-style call cleanly to `generateClassicMaxCityFrame`. */
export function generateMaxedStyleCityFrame(
  _style?: ArchitecturalStyleId,
  requestedDay = 100,
): ResearchDayFrame {
  return generateClassicMaxCityFrame(requestedDay);
}

const NON_TRANSFER_CAUSE_RE =
  /"cause"\s*:\s*"(?:production|consumption|upkeep|tax|processing|cost|refund|escrow_out|settled_escrow)"/;
const PRODUCTION_CAUSE_RE = /"cause"\s*:\s*"production"/;
const BUILDING_ID_RE = /"building"\s*:\s*"([^"]+)"/;
const POSITIVE_QTY_RE = /"qty"\s*:\s*([1-9]\d*(?:\.\d+)?|0\.[0-9]*[1-9]\d*)/;

function pushFilteredEventLine(
  line: string,
  out: ObserverEvent[],
  producedCollector?: { seen: boolean; ids: Set<string> },
): void {
  if (line.length <= 10) return;
  if (line.includes('"channel_delivery_checked"')) return;
  if (line.includes('"resource_flow"')) {
    if (producedCollector && PRODUCTION_CAUSE_RE.test(line)) {
      producedCollector.seen = true;
      if (POSITIVE_QTY_RE.test(line)) {
        const bm = BUILDING_ID_RE.exec(line);
        if (bm && bm[1]) producedCollector.ids.add(bm[1]);
      }
      return;
    }
    if (NON_TRANSFER_CAUSE_RE.test(line)) return;
  }
  try {
    const parsed = JSON.parse(line) as ObserverEvent;
    if (parsed && typeof parsed.type === "string") out.push(parsed);
  } catch {
    // Skip malformed trailing line cleanly
  }
}

/**
 * Fast pre-filtered JSONL parser: skips 99.5% of per-building production/consumption/upkeep/tax &
 * channel_delivery_checked noise lines BEFORE calling `JSON.parse()` -> 20–40× faster on Day 98 (`118,701` lines),
 * while preserving exact `producedBuildingIds` parity for building `working`/`starved` counts!
 */
export function parseDayEventsJsonlFast(text: string): ObserverEvent[] {
  const out: ObserverEvent[] = [];
  const produced = { seen: false, ids: new Set<string>() };
  const len = text.length;
  let pos = 0;
  while (pos < len) {
    let nl = text.indexOf("\n", pos);
    if (nl === -1) nl = len;
    if (nl - pos > 10) {
      pushFilteredEventLine(text.slice(pos, nl), out, produced);
    }
    pos = nl + 1;
  }
  if (produced.seen) {
    out.push({
      type: "_eridu_produced_buildings",
      data: { ids: Array.from(produced.ids) },
    } as unknown as ObserverEvent);
  }
  return out;
}

interface DayEventsFetchResult {
  events: ObserverEvent[];
  eventsUnavailable: boolean;
  eventsLoadError: string | null;
}

const fastEventsCache = new Map<string, Promise<DayEventsFetchResult>>();

/** Clear cached day frames & event files (used by Retry button & fault-injection tests). */
export function clearResearchDayCache(sourceId?: string, day?: number): void {
  if (!sourceId) {
    dayFrameCache.clear();
    fastEventsCache.clear();
    inFlightDayLoads.clear();
    void deletePersistedFramesByPrefix();
    return;
  }
  if (typeof day === "number") {
    const key = `${sourceId}|${day}`;
    dayFrameCache.delete(key);
    fastEventsCache.delete(key);
    inFlightDayLoads.delete(key);
    void deletePersistedFramesByPrefix(`|${sourceId}|`);
    return;
  }
  const prefix = `${sourceId}|`;
  for (const k of [...dayFrameCache.keys()]) if (k.startsWith(prefix)) dayFrameCache.delete(k);
  for (const k of [...fastEventsCache.keys()]) if (k.startsWith(prefix)) fastEventsCache.delete(k);
  for (const k of [...inFlightDayLoads.keys()]) if (k.startsWith(prefix)) inFlightDayLoads.delete(k);
  void deletePersistedFramesByPrefix(`|${sourceId}|`);
}

export { getGameCacheStats };

function makeAbortError(): Error {
  const err = new Error("Aborted");
  err.name = "AbortError";
  return err;
}

function isAbortError(err: unknown): boolean {
  return Boolean(err && typeof err === "object" && "name" in err && (err as { name?: string }).name === "AbortError");
}

export function isResearchDayCached(sourceId: string, day: number): boolean {
  if (sourceId === "synthetic:n100" || sourceId === "synthetic:n37") return true;
  const d = Math.round(day);
  if (dayFrameCache.has(`${sourceId}|${d}`)) return true;
  const ready = packedIndexReady.get(sourceId);
  if (!ready) return false;
  // Entry-backed packs list all 100 days in metadata, so check actual frame residency!
  return ready.hasLoadedDay ? ready.hasLoadedDay(d) : ready.days.includes(d);
}

export async function loadDayEventsFast(
  resolvedId: string,
  run: Run,
  day: number,
  signal?: AbortSignal,
  cacheResult=true,
  publicBase?:string,
): Promise<DayEventsFetchResult> {
  if (signal?.aborted) throw makeAbortError();
  const key = `${resolvedId}|${day}`;
  const cached = fastEventsCache.get(key);
  if (cached) return cached;
  const p = (async (): Promise<DayEventsFetchResult> => {
    let fastErr: string | null = null;
    let fastHttpFailed = false;
    if (typeof fetch === "function") {
      // L1 Server Disk Cache fast path: fetches pre-filtered ~80 KB JSON instead of streaming 54 MB raw JSONL!
      // Falls back transparently to `/data/.../day-XXX.jsonl` on 404/non-2xx so fault-injection tests keep 100% parity.
      try {
        const cacheMode: RequestCache = resolvedId.endsWith("/live") ? "no-store" : "default";
        const cacheUrl = resolvePublicUrl(`/cache/events/${resolvedId}/day-${String(day).padStart(3, "0")}.json`,publicBase);
        const cRes = await fetch(cacheUrl, signal ? { cache: cacheMode, signal } : { cache: cacheMode });
        if (signal?.aborted) throw makeAbortError();
        if (cRes.ok) {
          const payload = (await cRes.json()) as { events?: ObserverEvent[] };
          if (signal?.aborted) throw makeAbortError();
          if (payload && Array.isArray(payload.events)) {
            if (cRes.headers.get("X-Eridu-Cache") === "HIT") recordServerCacheHit();
            else recordColdCompute();
            return { events: payload.events, eventsUnavailable: false, eventsLoadError: null };
          }
        }
      } catch (err) {
        if (signal?.aborted || isAbortError(err)) throw makeAbortError();
        // Fall back seamlessly to raw `/data/` endpoint below
      }
      try {
        const cacheMode: RequestCache = resolvedId.endsWith("/live") ? "no-store" : "default";
        const url = resolvePublicUrl(`/data/${resolvedId}/observer/events/day-${String(day).padStart(3, "0")}.jsonl`,publicBase);
        const res = await fetch(url, signal ? { cache: cacheMode, signal } : { cache: cacheMode });
        if (signal?.aborted) throw makeAbortError();
        if (res.ok) {
          // Non-blocking chunked stream reader: yields every ~4 MB so 54 MB Day 98 JSONL NEVER stalls the main thread!
          // Supports immediate AbortSignal cancellation so scrubbing past a 55 MB day frees the socket & CPU instantly!
          if (res.body && typeof res.body.getReader === "function") {
            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            const out: ObserverEvent[] = [];
            let carry = "";
            let bytesSinceYield = 0;
            const YIELD_BYTES = 4 * 1024 * 1024;
            try {
              while (true) {
                if (signal?.aborted) throw makeAbortError();
                const { value, done } = await reader.read();
                if (signal?.aborted) throw makeAbortError();
                if (done) break;
                if (value && value.byteLength > 0) {
                  bytesSinceYield += value.byteLength;
                  const chunk = carry + decoder.decode(value, { stream: true });
                  let pos = 0;
                  while (true) {
                    const nl = chunk.indexOf("\n", pos);
                    if (nl === -1) break;
                    if (nl - pos > 10) pushFilteredEventLine(chunk.slice(pos, nl), out);
                    pos = nl + 1;
                  }
                  carry = pos < chunk.length ? chunk.slice(pos) : "";
                  if (bytesSinceYield >= YIELD_BYTES) {
                    bytesSinceYield = 0;
                    await new Promise((r) => setTimeout(r, 0));
                    if (signal?.aborted) throw makeAbortError();
                  }
                }
              }
            } catch (readErr) {
              try { await reader.cancel(); } catch { /* ignore */ }
              throw readErr;
            }
            const tail = carry + decoder.decode();
            if (tail.length > 10) pushFilteredEventLine(tail, out);
            return { events: out, eventsUnavailable: false, eventsLoadError: null };
          }
          const text = await res.text();
          if (signal?.aborted) throw makeAbortError();
          return { events: parseDayEventsJsonlFast(text), eventsUnavailable: false, eventsLoadError: null };
        }
        fastHttpFailed = true;
        fastErr = `HTTP ${res.status} for day-${String(day).padStart(3, "0")}.jsonl`;
      } catch (err) {
        if (signal?.aborted || isAbortError(err)) throw makeAbortError();
        fastErr = err instanceof Error ? err.message : String(err ?? "fetch error");
      }
    }
    // If direct HTTP returned a real non-2xx error (404 / 500), do NOT silently swallow into valid `[]`!
    // Otherwise try `run.dayEvents(day)` (for custom test fetchers) which also throws on missing/null files.
    if (!fastHttpFailed) {
      try {
        const evs = await run.dayEvents(day, true);
        return { events: evs, eventsUnavailable: false, eventsLoadError: null };
      } catch (err) {
        if (signal?.aborted || isAbortError(err)) throw makeAbortError();
        const msg = err instanceof Error ? err.message : String(err ?? "events load failed");
        fastErr = fastErr ? `${fastErr}; ${msg}` : msg;
      }
    }
    return {
      events: [],
      eventsUnavailable: true,
      eventsLoadError: fastErr ?? `Failed to load events for Day ${day}`,
    };
  })();
  p.then((res) => {
    // NEVER cache failed event fetches so clicking `Retry` immediately retries fresh!
    if (res.eventsUnavailable && fastEventsCache.get(key) === p) fastEventsCache.delete(key);
  }).catch(() => {
    if (fastEventsCache.get(key) === p) fastEventsCache.delete(key);
  });
  if(!cacheResult)return p;
  if (!signal) {
    fastEventsCache.set(key, p);
  } else {
    // Only cache aborted-capable loads once they finish cleanly!
    p.then((res) => {
      if (!res.eventsUnavailable && !fastEventsCache.has(key)) {
        fastEventsCache.set(key, Promise.resolve(res));
      }
    }).catch(() => { /* aborted — never cache */ });
  }
  return p;
}

/** Parse raw `machine_only.json` into a verified `AfterlifeSeries` using the single shared `classifyAfterlifeSeries` implementation. */
export const parseAfterlifeSeries = classifyAfterlifeSeries;

export type { AfterlifeLoadResult };

type RawAfterlifeFetchResult =
  | { status: "ok"; raw: unknown }
  | { status: "missing" }
  | { status: "error"; error: string };

const afterlifeRawCache = new Map<string, Promise<RawAfterlifeFetchResult>>();
// Per-run memo of last continuation failure so Act I day-stepping NEVER spams failed `/afterlife/` 500s
// while direct `loadRunAfterlifeResult()` / Retry calls still evict `afterlifeRawCache` and re-fetch cleanly!
const afterlifeLastErrorByRun = new Map<string, AfterlifeLoadResult>();
const afterlifeOkByRun = new Map<string, AfterlifeLoadResult>();
// Active in-progress live runs or catalog runs with no recorded afterlife yet (skip `/afterlife/<run>.json` to guarantee 0 HTTP 404s!)
const liveRunsWithoutAfterlife = new Set<string>();
const catalogAfterlifeMetaByName = new Map<
  string,
  {
    packed_continuation?: boolean;
    afterlifeLastDay?: number | null;
    afterlifeRegime?: AfterlifeRegime;
    hasAfterlife?: boolean;
  }
>();

/** Clear cached continuation (`machine_only.json`) results (used by explicit Retry & fault-injection tests). */
export function clearAfterlifeCache(runName?: string): void {
  if (!runName) {
    afterlifeRawCache.clear();
    afterlifeLastErrorByRun.clear();
    afterlifeOkByRun.clear();
    liveRunsWithoutAfterlife.clear();
    catalogAfterlifeMetaByName.clear();
    return;
  }
  const clean = runName.trim();
  afterlifeRawCache.delete(clean);
  afterlifeLastErrorByRun.delete(clean);
  afterlifeOkByRun.delete(clean);
  liveRunsWithoutAfterlife.delete(clean);
  catalogAfterlifeMetaByName.delete(clean);
}

/**
 * Load a run's Days 100->400 machine-only continuation series with explicit `{ status, series, error }`:
 *   - Caches the raw unrounded JSON payload and runs `classifyAfterlifeSeries(clean, raw, { expectedD100Score, expectedTargetDay: opts?.expectedTargetDay ?? 400 })`
 *     directly on ONE single path identical to `vite.config.ts` (ZERO pre-classification divergence!).
 *   - HTTP 404 -> `{ status: "missing", series: null }`
 *   - HTTP 500 / network / parse error -> `{ status: "error", series: null, error }` AND immediately evicted from cache so Retry re-fetches!
 */
export function loadRunAfterlifeResult(
  runName: string,
  opts?: { expectedD100Score?: number; expectedTargetDay?: number },
): Promise<AfterlifeLoadResult> {
  const clean = runName.trim().replace(/^cities\//, "");
  if (!clean || clean.startsWith("synthetic:") || !/^[a-zA-Z0-9._-]+$/.test(clean)) {
    return Promise.resolve({ status: "missing", series: null });
  }
  if (liveRunsWithoutAfterlife.has(clean)) {
    return Promise.resolve({ status: "missing", series: null });
  }
  const isCommunity = runName.trim().startsWith("cities/") || communitySlugSet.has(clean);
  const classifyRaw = (fetched: RawAfterlifeFetchResult): AfterlifeLoadResult => {
    if (fetched.status === "missing") return { status: "missing", series: null };
    if (fetched.status === "error") return { status: "error", series: null, error: fetched.error };
    const parsed = classifyAfterlifeSeries(clean, fetched.raw, {
      expectedD100Score: opts?.expectedD100Score,
      expectedTargetDay: opts?.expectedTargetDay ?? 400,
    });
    if (parsed) {
      return { status: "ok", series: parsed as unknown as AfterlifeSeries };
    }
    if (isCommunity) {
      const communityParsed = classifyCommunityContinuation(clean, fetched.raw);
      if (communityParsed) {
        return { status: "ok", series: communityParsed };
      }
    }
    return { status: "error", series: null, error: "Invalid continuation series payload" };
  };
  const existing = afterlifeRawCache.get(clean);
  if (existing) {
    return existing.then((fetched) => {
      const res = classifyRaw(fetched);
      if (res.status === "ok") {
        afterlifeLastErrorByRun.delete(clean);
        afterlifeOkByRun.set(clean, res);
      }
      return res;
    });
  }
  const p = (async (): Promise<RawAfterlifeFetchResult> => {
    if (typeof fetch !== "function") {
      return { status: "missing" };
    }
    if (isCommunity) {
      if (!communityMetaBySlug.has(clean)) {
        await listAvailableRuns().catch(() => []);
      }
      const regMeta = communityMetaBySlug.get(clean);
      if (
        regMeta &&
        (regMeta.hasAfterlife === false ||
          regMeta.afterlifeRegime === "none" ||
          (regMeta.afterlifeLastDay == null &&
            regMeta.afterlifeTargetDay == null &&
            !String(regMeta.verifiedStatus ?? "").startsWith("verified_")))
      ) {
        return { status: "missing" };
      }
    } else {
      if (!catalogAfterlifeMetaByName.has(clean) && cachedRunsPromise) {
        await cachedRunsPromise.catch(() => []);
      }
      const catMeta = catalogAfterlifeMetaByName.get(clean);
      if (
        catMeta &&
        (catMeta.afterlifeLastDay == null || catMeta.afterlifeRegime === "none") &&
        catMeta.packed_continuation === false
      ) {
        return { status: "missing" };
      }
    }
    const url = isCommunity
      ? resolvePublicUrl(`/cities/${encodeURIComponent(clean)}/cache/machine_only.json`)
      : resolvePublicUrl(`/afterlife/${encodeURIComponent(clean)}.json`);
    let res: Response;
    try {
      res = await fetch(url, { cache: "default" });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? "network error");
      return { status: "error", error: `Failed to fetch continuation: ${msg}` };
    }
    if (res.status === 404) {
      return { status: "missing" };
    }
    if (!res.ok) {
      return { status: "error", error: `HTTP ${res.status} loading continuation` };
    }
    let raw: unknown;
    try {
      raw = (await res.json()) as unknown;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? "invalid JSON");
      return { status: "error", error: `Malformed continuation JSON: ${msg}` };
    }
    return { status: "ok", raw };
  })();
  p.then((fetched) => {
    // Sol #1: NEVER cache a failed continuation fetch in `afterlifeRawCache` so explicit Retry genuinely re-fetches,
    // while recording `afterlifeLastErrorByRun` so Act I day-stepping does not spam repeated 500s!
    if (fetched.status === "error") {
      afterlifeLastErrorByRun.set(clean, { status: "error", series: null, error: fetched.error });
      afterlifeOkByRun.delete(clean);
      if (afterlifeRawCache.get(clean) === p) afterlifeRawCache.delete(clean);
    } else if (fetched.status === "missing") {
      afterlifeLastErrorByRun.delete(clean);
      afterlifeOkByRun.delete(clean);
    }
  }).catch(() => {
    if (afterlifeRawCache.get(clean) === p) afterlifeRawCache.delete(clean);
  });
  afterlifeRawCache.set(clean, p);
  return p.then((fetched) => {
    const res = classifyRaw(fetched);
    if (res.status === "error") {
      afterlifeLastErrorByRun.set(clean, res);
      afterlifeOkByRun.delete(clean);
      if (afterlifeRawCache.get(clean) === p) afterlifeRawCache.delete(clean);
    } else if (res.status === "ok") {
      afterlifeLastErrorByRun.delete(clean);
      afterlifeOkByRun.set(clean, res);
    }
    return res;
  });
}

/**
 * Parse a community city's `machine_only.json` when its Act I horizon is > 100 (e.g., 160d or 200d -> 400d).
 * For standard Day-100 runs, `classifyAfterlifeSeries` in `brand.ts` handles validation first.
 */
function classifyCommunityContinuation(slug: string, raw: unknown): AfterlifeSeries | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as { to?: unknown; series?: unknown };
  if (!rec.series || typeof rec.series !== "object" || Array.isArray(rec.series)) return null;
  const entries: Array<readonly [number, number]> = [];
  for (const [k, v] of Object.entries(rec.series as Record<string, unknown>)) {
    const tk = k.trim();
    if (!/^\d+$/.test(tk) || typeof v !== "number" || !Number.isFinite(v)) return null;
    entries.push([Number(tk), v] as const);
  }
  if (entries.length < 2) return null;
  entries.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < entries.length; i++) {
    if (entries[i]![0] !== entries[i - 1]![0] + 1) return null;
  }
  const startDay = entries[0]![0];
  const lastDay = entries[entries.length - 1]![0];
  const targetDay = typeof rec.to === "number" && Number.isFinite(rec.to) ? Math.round(rec.to) : Math.max(400, lastDay);
  if (lastDay > targetDay) return null;
  const baseScore = Math.round(entries[0]![1]);
  const lastScore = Math.round(entries[entries.length - 1]![1]);
  const preEndIdx = Math.max(0, entries.length - (lastDay === targetDay ? 2 : 1));
  const preEndDay = entries[preEndIdx]![0];
  const span = Math.max(1, preEndDay - startDay);
  const win = Math.max(1, Math.min(30, Math.floor(span * 0.25)));
  const byDay = new Map<number, number>(entries);
  const earlyMeanGain = byDay.has(startDay + win) ? (byDay.get(startDay + win)! - entries[0]![1]) / win : 0;
  const lateMeanGain = byDay.has(preEndDay - win) ? (byDay.get(preEndDay)! - byDay.get(preEndDay - win)!) / win : 0;
  let flatStreak = 0;
  let firstStallDay: number | null = null;
  for (let i = 1; i < entries.length; i++) {
    const prev = entries[i - 1]![1];
    const cur = entries[i]![1];
    flatStreak = prev > 0 && cur < prev * 1.001 ? flatStreak + 1 : 0;
    if (flatStreak >= 10 && firstStallDay === null) firstStallDay = entries[i]![0];
  }
  const stallVerified = lastDay < targetDay && firstStallDay === lastDay;
  let accelRatio: number | null = null;
  let regime: AfterlifeRegime = "linear";
  if (lastDay < targetDay) {
    regime = stallVerified ? "stalled" : "incomplete";
  } else if (earlyMeanGain <= 0) {
    regime = "undefined";
  } else if (lateMeanGain <= 0) {
    accelRatio = Math.round((lateMeanGain / earlyMeanGain) * 1000) / 1000;
    regime = "reversal";
  } else {
    accelRatio = Math.round((lateMeanGain / earlyMeanGain) * 1000) / 1000;
    regime = accelRatio > 1.5 ? "accelerating" : accelRatio >= 0.9 ? "linear" : "decelerating";
  }
  const points: AfterlifePoint[] = entries.map(([d, s], i) => ({
    day: d,
    score: Math.round(s),
    dailyGain: i > 0 ? Math.round(s - entries[i - 1]![1]) : 0,
  }));
  return {
    runName: slug,
    targetDay,
    lastDay,
    stalledAtCeiling: stallVerified,
    stallVerified,
    d100Score: baseScore,
    d399Score: byDay.has(targetDay - 1) ? Math.round(byDay.get(targetDay - 1)!) : lastScore,
    lastScore,
    multToEnd: Math.round((lastScore / Math.max(1, baseScore)) * 1000) / 1000,
    gainD101: entries.length > 1 ? Math.round(entries[1]![1] - entries[0]![1]) : 0,
    gainPreEnd: preEndIdx > 0 ? Math.round(entries[preEndIdx]![1] - entries[preEndIdx - 1]![1]) : 0,
    earlyMeanGain,
    lateMeanGain,
    accelRatio,
    regime,
    points,
  };
}

interface CommunityBundleMeta {
  slug: string;
  submission: CommunitySubmissionMeta | null;
  blueprints: BlueprintRecord[];
  cityTheme: OpenEriduTheme | null;
  manifest: Manifest;
  summary: DaySummary[];
}

const communityBundleCache = new Map<string, Promise<CommunityBundleMeta>>();

async function fetchJsonOptional<T>(url: string, signal?: AbortSignal): Promise<T | null> {
  try {
    const res = await fetch(url, { cache: "default", signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) throw err;
    return null;
  }
}

async function openCommunityBundle(slug: string, signal?: AbortSignal): Promise<CommunityBundleMeta> {
  const existing = communityBundleCache.get(slug);
  if (existing) return existing;
  const base = resolvePublicUrl(`/cities/${encodeURIComponent(slug)}`);
  const p = (async (): Promise<CommunityBundleMeta> => {
    // Zero-404 bundle load: hydrate registry metadata first on cold deep links, then honor declared
    // manifest/summary/theme paths (falling back to observer paths only when primary paths are absent)!
    if (!communityMetaBySlug.has(slug)) {
      await listAvailableRuns().catch(() => []);
    }
    const regMeta = communityMetaBySlug.get(slug);
    const manifestRel = (regMeta?.manifestPath || "cache/export/manifest.json").replace(/^\/+/, "");
    const summaryRel = (regMeta?.summaryPath || "cache/export/summary.json").replace(/^\/+/, "");
    const shouldFetchTheme = regMeta?.hasCityTheme !== false;
    const [submissionRaw, blueprintsRaw, themeRaw, manifestPrimary, summaryPrimary] = await Promise.all([
      fetchJsonOptional<CommunitySubmissionMeta>(`${base}/submission.json`, signal),
      fetchJsonOptional<BlueprintRecord[] | { blueprints?: BlueprintRecord[] }>(`${base}/blueprints.json`, signal),
      shouldFetchTheme ? fetchJsonOptional<OpenEriduTheme>(`${base}/city_theme.json`, signal) : Promise.resolve(null),
      fetchJsonOptional<Manifest>(`${base}/${manifestRel}`, signal),
      fetchJsonOptional<DaySummary[] | { days?: DaySummary[] }>(`${base}/${summaryRel}`, signal),
    ]);
    const manifest =
      manifestPrimary ??
      (manifestRel !== "cache/export/observer/run_manifest.json"
        ? await fetchJsonOptional<Manifest>(`${base}/cache/export/observer/run_manifest.json`, signal)
        : null);
    if (!manifest) {
      throw new RunLoadError(`cities/${slug}`, 0, `Missing manifest for community city ${slug}`);
    }
    const rawSummary =
      summaryPrimary ??
      (summaryRel !== "cache/export/observer/aggregates/daily_summary.json"
        ? await fetchJsonOptional<DaySummary[] | { days?: DaySummary[] }>(`${base}/cache/export/observer/aggregates/daily_summary.json`, signal)
        : null);
    const summary: DaySummary[] = Array.isArray(rawSummary)
      ? rawSummary
      : Array.isArray(rawSummary?.days)
        ? rawSummary.days
        : [];
    const rawBlueprints: BlueprintRecord[] = Array.isArray(blueprintsRaw)
      ? blueprintsRaw
      : Array.isArray(blueprintsRaw?.blueprints)
        ? blueprintsRaw.blueprints
        : [];
    const blueprints: BlueprintRecord[] = rawBlueprints.map((bp) => {
      const url = bp.spec?.previewImageUrl;
      if (url && !url.startsWith("data:") && !/^https?:\/\//i.test(url)) {
        const resolvedPreview = url.startsWith("/")
          ? resolvePublicUrl(url)
          : `${base}/${url.replace(/^\.?\//, "")}`;
        return {
          ...bp,
          spec: { ...bp.spec, previewImageUrl: resolvedPreview },
        };
      }
      return bp;
    });
    const submission: CommunitySubmissionMeta | null = submissionRaw ?? (regMeta
      ? {
          slug,
          title: regMeta.title,
          tagline: regMeta.tagline,
          author: regMeta.author,
          engineVersion: regMeta.engineVersion ?? "Open Eridu v1",
          verifiedStatus: regMeta.verifiedStatus,
          customMods: regMeta.customMods,
          bundleSha256: regMeta.bundleSha256,
          highestTier: regMeta.highestTier,
          uniqueBlueprints: regMeta.uniqueBlueprints ?? blueprints.length,
          sourceRepoUrl: regMeta.sourceRepoUrl,
          submittedAt: regMeta.submittedAt,
        }
      : null);
    return {
      slug,
      submission,
      blueprints,
      cityTheme: themeRaw ?? regMeta?.cityTheme ?? null,
      manifest,
      summary,
    };
  })();
  p.catch(() => {
    if (communityBundleCache.get(slug) === p) communityBundleCache.delete(slug);
  });
  communityBundleCache.set(slug, p);
  return p;
}

/**
 * SOL P1-3: Replay-verified root `blueprints.json` catalog is AUTHORITATIVE over snapshot copies
 * (snapshot blueprints are used ONLY as fallback when root catalog is empty).
 */
export function resolveAuthoritativeBlueprints(
  catalogBlueprints: readonly BlueprintRecord[] | undefined,
  snapshotBlueprints: readonly BlueprintRecord[] | undefined,
): readonly BlueprintRecord[] {
  if (catalogBlueprints && catalogBlueprints.length > 0) return catalogBlueprints;
  return snapshotBlueprints ?? [];
}

function normalizeIntegerDay(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isInteger(raw) && raw >= 1) return raw;
  if (typeof raw === "string" && /^\d+$/.test(raw.trim())) {
    const n = Number(raw.trim());
    if (Number.isInteger(n) && n >= 1) return n;
  }
  return null;
}

/**
 * Strictly day-scope blueprint origination, cultural adoption & built counts to the landmarks
 * actually standing on `day` (SOL P1-2: historical days NEVER display future end-of-run adoptions!).
 */
export function scopeBlueprintsToDay(
  sourceBlueprints: readonly BlueprintRecord[],
  towers: readonly CityTowerPlacement[] | undefined,
  day: number,
): BlueprintRecord[] {
  const standingTowers = (towers ?? []).filter((t) => {
    const bd = normalizeIntegerDay((t as { builtDay?: unknown }).builtDay);
    return bd === null || bd <= day;
  });
  return sourceBlueprints
    .filter((b) => {
      const dd = normalizeIntegerDay((b as { designedDay?: unknown }).designedDay);
      return dd === null || dd <= day;
    })
    .map((bp) => {
      const bpId = bp.spec?.id;
      const originator = bp.originatorSeatId ?? bp.authorSeat;
      const matchingTowers = bpId
        ? standingTowers.filter((t) => t.blueprintId === bpId)
        : [];
      const adoptedSet = new Set<string>();
      for (const t of matchingTowers) {
        const ext = t as CityTowerPlacement & {
          seatId?: string;
          adopted?: boolean;
          originatorSeatId?: string;
        };
        const seat = ext.ownerSeat ?? ext.seatId ?? "";
        if (!seat) continue;
        const orig = ext.originatorSeatId ?? ext.authorSeat ?? originator;
        if (ext.adopted === true || (orig && seat !== orig)) {
          adoptedSet.add(seat);
        }
      }
      const adoptedBySeats = [...adoptedSet];
      return {
        ...bp,
        originatorSeatId: originator,
        adoptedBySeats,
        licensees: adoptedBySeats,
        adoptionCount: adoptedBySeats.length,
        builtCount: matchingTowers.length,
      };
    });
}

async function loadCommunityDayInternal(
  resolvedId: string,
  requestedDay: number,
  autoPrefetchNeighbors: boolean,
  signal?: AbortSignal,
): Promise<ResearchDayFrame> {
  const slug = resolvedId.slice("cities/".length).replace(/\/.*$/, "").trim();
  if (!slug || !/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(slug)) {
    throw new RunLoadError(resolvedId, requestedDay, `Invalid community city slug: ${resolvedId}`);
  }
  communitySlugSet.add(slug);

  const reqDayInt = requestedDay > 0 ? Math.max(1, Math.round(requestedDay)) : 0;
  if (reqDayInt > 0) {
    const quickCached = dayFrameCache.get(`${resolvedId}|${reqDayInt}`);
    if (quickCached) {
      recordMemoryCacheHit();
      if (autoPrefetchNeighbors && !signal?.aborted && reqDayInt < quickCached.totalDays) {
        setTimeout(() => prefetchResearchDay(resolvedId, reqDayInt + 1), 0);
      }
      return quickCached;
    }
    const quickInFlight = inFlightDayLoads.get(`${resolvedId}|${reqDayInt}`);
    if (quickInFlight) {
      const frame = signal
        ? await new Promise<ResearchDayFrame>((resolve, reject) => {
            if (signal.aborted) {
              reject(makeAbortError());
              return;
            }
            const onAbort = () => reject(makeAbortError());
            signal.addEventListener("abort", onAbort, { once: true });
            quickInFlight.then(
              (val) => {
                signal.removeEventListener("abort", onAbort);
                resolve(val);
              },
              (err) => {
                signal.removeEventListener("abort", onAbort);
                reject(err);
              },
            );
          })
        : await quickInFlight;
      if (signal?.aborted) throw makeAbortError();
      return frame;
    }
  }

  const base = resolvePublicUrl(`/cities/${encodeURIComponent(slug)}/cache/export/observer`);
  const fetchCommunityDayEvents = async (
    targetDay: number,
  ): Promise<{ events: ObserverEvent[]; unavailable: boolean; error: string | null }> => {
    const pad = String(targetDay).padStart(3, "0");
    try {
      const r = await fetch(`${base}/events/day-${pad}.jsonl`, { cache: "default", signal });
      if (r.status === 404) return { events: [], unavailable: false, error: null };
      if (!r.ok) return { events: [], unavailable: true, error: `HTTP ${r.status} loading events` };
      const txt = await r.text();
      const parsed: ObserverEvent[] = [];
      for (const line of txt.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          parsed.push(JSON.parse(trimmed) as ObserverEvent);
        } catch {
          /* skip malformed line */
        }
      }
      return { events: parsed, unavailable: false, error: null };
    } catch (err) {
      if (signal?.aborted || isAbortError(err)) throw err;
      return { events: [], unavailable: true, error: err instanceof Error ? err.message : String(err) };
    }
  };

  // Cold Dawn #11b: When a positive day is requested (e.g. `?run=openeridu-ziggurat-metro-01&day=68`),
  // kick off manifest/bundle + snapshot + events + afterlife IN PARALLEL in ONE HTTP round-trip!
  const bundlePromise = openCommunityBundle(slug, signal);
  const afterlifePromise = loadRunAfterlifeResult(`cities/${slug}`);
  const speculativeSnapPromise =
    reqDayInt > 0
      ? fetchJsonOptional<Snapshot>(
          `${base}/snapshots/day-${String(reqDayInt).padStart(3, "0")}.json`,
          signal,
        )
      : null;
  const speculativeEvPromise = reqDayInt > 0 ? fetchCommunityDayEvents(reqDayInt) : null;
  // Prevent unhandled AbortError rejections if `bundlePromise` aborts or cache hits before awaiting speculative fetches
  void afterlifePromise.catch(() => {});
  void speculativeSnapPromise?.catch(() => {});
  void speculativeEvPromise?.catch(() => {});

  const bundle = await bundlePromise;
  if (signal?.aborted) throw makeAbortError();
  const maxDay = Math.max(1, bundle.manifest.committed_days || bundle.manifest.days || 1);
  const day = requestedDay <= 0 ? maxDay : Math.max(1, Math.min(maxDay, Math.round(requestedDay)));
  const cacheKey = `${resolvedId}|${day}`;

  const scheduleNextDay = () => {
    if (!autoPrefetchNeighbors || signal?.aborted) return;
    if (day < maxDay) {
      setTimeout(() => prefetchResearchDay(resolvedId, day + 1), 0);
    }
  };

  const cached = dayFrameCache.get(cacheKey);
  if (cached) {
    recordMemoryCacheHit();
    scheduleNextDay();
    return cached;
  }

  const existing = inFlightDayLoads.get(cacheKey);
  if (existing) {
    const frame = signal
      ? await new Promise<ResearchDayFrame>((resolve, reject) => {
          if (signal.aborted) {
            reject(makeAbortError());
            return;
          }
          const onAbort = () => reject(makeAbortError());
          signal.addEventListener("abort", onAbort, { once: true });
          existing.then(
            (val) => {
              signal.removeEventListener("abort", onAbort);
              resolve(val);
            },
            (err) => {
              signal.removeEventListener("abort", onAbort);
              reject(err);
            },
          );
        })
      : await existing;
    if (signal?.aborted) throw makeAbortError();
    scheduleNextDay();
    return frame;
  }

  const loadPromise = (async (): Promise<ResearchDayFrame> => {
    const versionTag = String(
      bundle.submission?.bundleSha256 ||
        bundle.manifest.fingerprint ||
        `${maxDay}:${bundle.manifest.score ?? 0}`,
    );
    const persistedKey = buildFrameCacheKey(resolvedId, "directed-v1:" + versionTag, day);
    const persistedFrame = await readPersistedDayFrame(persistedKey);
    if (signal?.aborted) throw makeAbortError();
    if (persistedFrame && !persistedFrame.eventsUnavailable) {
      dayFrameCache.set(cacheKey, persistedFrame);
      return persistedFrame;
    }

    const dayPad = String(day).padStart(3, "0");
    // Reuse speculative parallel fetches when `day === reqDayInt` (zero duplicate HTTP calls!)
    const useSpeculative = day === reqDayInt && speculativeSnapPromise !== null && speculativeEvPromise !== null;
    const [snapshot, evRes, afterlifeRes] = await Promise.all([
      useSpeculative
        ? speculativeSnapPromise!
        : fetchJsonOptional<Snapshot>(`${base}/snapshots/day-${dayPad}.json`, signal),
      useSpeculative ? speculativeEvPromise! : fetchCommunityDayEvents(day),
      afterlifePromise,
    ]);
    if (signal?.aborted) throw makeAbortError();
    if (!snapshot) {
      throw new RunLoadError(resolvedId, day, `Missing snapshots/day-${dayPad}.json in community city ${slug}`);
    }

    const runShim = {
      manifest: bundle.manifest,
      summary: bundle.summary,
    } as unknown as Run;

    const frame = buildFrameFromRealDay(
      resolvedId,
      slug,
      runShim,
      day,
      snapshot,
      null,
      evRes.events,
      null,
    );
    frame.eventsUnavailable = evRes.unavailable;
    frame.eventsLoadError = evRes.error;
    frame.afterlifeResult = afterlifeRes;
    if (afterlifeRes.series) frame.afterlife = afterlifeRes.series;

    // Sol P0-3 / P1-2 / P1-3: root replay-verified `bundle.blueprints` catalog is AUTHORITATIVE over snapshot copies,
    // strictly day-scoped to landmarks standing on `<= day` (NEVER leak future adoptions or tampered snapshot originators!).
    if (frame.towers) {
      frame.towers = frame.towers.filter((t) => typeof t.builtDay !== "number" || t.builtDay <= day);
    }
    const authoritativeCatalog = resolveAuthoritativeBlueprints(bundle.blueprints, frame.blueprints);
    frame.blueprints = scopeBlueprintsToDay(authoritativeCatalog, frame.towers, day);
    frame.cityTheme = frame.cityTheme ?? bundle.cityTheme;
    frame.submission = frame.submission ?? bundle.submission;
    if (frame.highestArchitecturalTier === undefined) {
      const towerMax = frame.towers?.reduce((m, t) => Math.max(m, t.tier), 0) ?? 0;
      const bpMax = frame.blueprints.reduce((m, b) => Math.max(m, b.spec?.tier ?? 0), 0);
      frame.highestArchitecturalTier = Math.max(1, towerMax, bpMax);
    }
    if (bundle.submission?.title) frame.displayTitle = bundle.submission.title;
    if (bundle.submission?.engineVersion) frame.eriduVersion = bundle.submission.engineVersion;
    if (bundle.submission?.author) frame.labName = `Open Eridu · ${bundle.submission.author}`;

    if (!evRes.unavailable) {
      dayFrameCache.set(cacheKey, frame);
      writePersistedDayFrameIdle(persistedKey, frame);
    }
    return frame;
  })();

  if (!signal) inFlightDayLoads.set(cacheKey, loadPromise);
  try {
    const frame = await loadPromise;
    scheduleNextDay();
    return frame;
  } finally {
    if (!signal && inFlightDayLoads.get(cacheKey) === loadPromise) inFlightDayLoads.delete(cacheKey);
  }
}

/** Backward-compatible helper returning the parsed `AfterlifeSeries | null`. */
export function loadRunAfterlife(
  runName: string,
  opts?: { expectedD100Score?: number; expectedTargetDay?: number },
): Promise<AfterlifeSeries | null> {
  return loadRunAfterlifeResult(runName, opts).then((r) => r.series);
}

export interface DayRequest {
  kind?: "day";
  source: string;
  name: string;
  day: number;
  key: string;
  publicBase: string;
  manifest?: Manifest;
  summary?: DaySummary[];
  afterlife: AfterlifeLoadResult;
  /** Cold Dawn #2: when true, worker returns `{ frame, snapshotScore }` for authoritative final-day continuation validation. */
  wrapResult?: boolean;
  /** When true, caller handles `writePersistedDayFrame` after continuation validation so persisted frames are always validated. */
  deferPersist?: boolean;
  /** Sprint 6 (F7): when true, worker streams snapshot byte progress events back to the main thread. */
  reportProgress?: boolean;
}
export interface PackedDecodeRequest {
  kind: "decodePacked";
  source: string;
  packUrl: string;
  publicBase: string;
  initialDay?: number;
}
export interface PackedGetFrameRequest {
  kind: "getPackedFrame";
  source: string;
  slot: number;
}
export type DayWorkerRequest = DayRequest | PackedDecodeRequest | PackedGetFrameRequest;
export interface DayWorkerResult {
  frame: ResearchDayFrame;
  snapshotScore: number | null;
}
export interface PackedWorkerResult {
  kind: "packedSlices";
  slices: PackedSlices;
}
export interface PackedWorkerRefResult {
  kind: "packedWorkerRef";
  manifest: Manifest;
  summary: DaySummary[];
  days: number[];
  lastScore: number | null;
  initialSlot: number;
  initialFrame: ResearchDayFrame;
  initialMessages: AgentChatMessage[];
}
export interface PackedFrameWorkerResult {
  kind: "packedFrame";
  slot: number;
  frame: ResearchDayFrame;
  messages: AgentChatMessage[];
}
export type DayWorkerResponse =
  | ResearchDayFrame
  | DayWorkerResult
  | PackedWorkerResult
  | PackedWorkerRefResult
  | PackedFrameWorkerResult;
export type DayReader = (request: DayRequest) => Promise<ResearchDayFrame | DayWorkerResult | null>;
type InternalDayReader = (
  request: DayRequest,
  onProgress?: RunLoadProgressCallback,
) => Promise<ResearchDayFrame | DayWorkerResult | null>;

let defaultDayWorkerChannel: ReturnType<
  typeof workerChannel<DayWorkerRequest, DayWorkerResponse, RunLoadProgressEvent>
> | null = null;
function getDefaultDayWorkerChannel() {
  if (typeof Worker === "undefined" || typeof document === "undefined") return undefined;
  if (!defaultDayWorkerChannel) {
    defaultDayWorkerChannel = workerChannel<DayWorkerRequest, DayWorkerResponse, RunLoadProgressEvent>(
      () => new Worker(new URL("./day.worker.ts", import.meta.url), { type: "module" }),
    );
  }
  return defaultDayWorkerChannel;
}
function getDefaultDayReader(): InternalDayReader | undefined {
  const ch = getDefaultDayWorkerChannel();
  if (!ch) return undefined;
  return (req, onProgress) =>
    ch.submit(req, onProgress) as Promise<ResearchDayFrame | DayWorkerResult | null>;
}

export function warmPlaybackDay(source: string, day: number, read: DayReader) {
  return loadResearchDayInternal(source, day, false, undefined, read);
}

const inFlightDayLoads = new Map<string, Promise<ResearchDayFrame>>();
const looseProgressListeners = new Map<string, Set<RunLoadProgressCallback>>();

function emitLooseProgress(cacheKey: string, event: RunLoadProgressEvent): void {
  const listeners = looseProgressListeners.get(cacheKey);
  if (!listeners || listeners.size === 0) return;
  for (const fn of listeners) {
    try {
      fn(event);
    } catch {
      // Never let UI progress listener break day loading
    }
  }
}

/** Background-prefetch adjacent research days (`day + 1`) sharing in-flight promises -> `<80ms` day steps! */
export function prefetchResearchDay(sourceId: string, requestedDay: number): void {
  if (
    sourceId === "synthetic:n100" ||
    sourceId === "synthetic:n37" ||
    isImperialMonumentsShowcaseId(sourceId) ||
    parseMaxedStyleCityId(sourceId) !== null ||
    requestedDay <= 0
  ) {
    return;
  }
  void loadResearchDayInternal(sourceId, requestedDay, false).catch(() => {});
}

/** Await any in-flight or uncached prefetch of `requestedDay` so QA can measure pure prefetched step latency cleanly. */
export async function awaitPrefetchDay(sourceId: string, requestedDay: number): Promise<void> {
  if (
    sourceId === "synthetic:n100" ||
    sourceId === "synthetic:n37" ||
    isImperialMonumentsShowcaseId(sourceId) ||
    parseMaxedStyleCityId(sourceId) !== null ||
    requestedDay <= 0
  ) {
    return;
  }
  await loadResearchDayInternal(sourceId, requestedDay, false).catch(() => {});
}

/**
 * Cold Dawn #11b: Idempotent shell-eval day prewarmer.
 * Call synchronously at module load (before React mounts) to start fetching `runs.json` /
 * community manifest + initial day snapshot & events IN PARALLEL with `import("./scene")`,
 * closing the `archDone -> setFrameStart` idle gap! Deduplicated cleanly via `inFlightDayLoads`.
 */
let prewarmStarted = false;

/**
 * Packs that Explore can open before its catalog arrives: the run that it opens by default (`resolveAutoRunId`) and the
 * runs that Home, Research and the Explorer Hub link to. Each path is the `packPath` of `public/corpus/bench-registry.json`, and
 * `fast-start.test.ts` fails when one drifts. A wrong or missing path costs nothing: the catalog registers the pack again.
 */
export const FAST_START_PACKS: Readonly<Record<string, string>> = {
  "astra-castle-n20-01": "/packs/astra-castle-n20-01.epack",
  "astra-castle-n20-02": "/packs/astra-castle-n20-02.epack",
  "astra63-castle-n20-01": "/runs/packs/astra63-castle-n20-01.epack",
  "sol-castle-n20-01": "/packs/sol-castle-n20-01.epack",
  "opus56-castle-n20-01": "/runs/packs/opus56-castle-n20-01.epack",
  "helium-castle-n20-01": "/runs/packs/helium-castle-n20-01.epack",
  "gov-opus56-c2-s1": "/runs/packs/gov-opus56-c2-s1.epack",
  "gov-sonnet56-c3-s1": "/runs/packs/gov-sonnet56-c3-s1.epack",
};
/** The run that Explore opens without `?run=`, while the catalog has not said otherwise. */
const FAST_START_DEFAULT = "astra63-castle-n20-01";

/** Starts the download of a known pack at once, in parallel with the catalog. */
function fastStartPack(runName: string, requestedDay?: number): void {
  const packUrl = FAST_START_PACKS[runName];
  if (!packUrl) return;
  const sourceId = `runs/${runName}/export`;
  if (!hasPackedRun(sourceId)) registerPackedRunUrl(sourceId, packUrl);
  // Eligible exact-day EntryPacketV1 runs fetch ONLY ~17-250 KB gz instead of the full `.epack`!
  const entry = (requestedDay && requestedDay > 0 ? lookupOpeningPacket(runName, requestedDay) : null) ?? lookupOpeningPacket(runName, 100);
  const day = requestedDay && requestedDay > 0 ? requestedDay : entry?.day;
  void loadPackedRunBundle(sourceId, undefined, day).catch(() => {});
}

export function prewarmInitialRunFromSearch(search?: string): void {
  if (prewarmStarted || typeof window === "undefined") return;
  prewarmStarted = true;
  try {
    const rawSearch = search ?? window.location.search ?? "";
    const fast = resolveFastEntry(rawSearch);
    if (fast) {
      const runName = /^runs\/([^/]+)\/export$/.exec(fast.sourceId)?.[1] ?? "";
      const packUrl = FAST_START_PACKS[runName];
      if (packUrl && !hasPackedRun(fast.sourceId)) registerPackedRunUrl(fast.sourceId, packUrl);
      // Fire the ~151 KB opening packet immediately; NEVER block or eagerly pull the 17 MB `.epack`!
      void loadPackedRunBundle(fast.sourceId, undefined, fast.day).catch(() => {});
      return;
    }
    const params = new URLSearchParams(rawSearch);
    const runParam = (params.get("run") || params.get("city") || "").trim();
    const dayRaw = Number(params.get("day") ?? 0);
    const requestedDay = Number.isFinite(dayRaw) && dayRaw > 0 ? Math.round(dayRaw) : 0;

    // Kick off run catalog discovery immediately in parallel
    const runsPromise = listAvailableRuns().catch(() => [] as RunOption[]);
    const named = /^runs\/([^/]+)\/export$/.exec(runParam)?.[1] ?? runParam;
    fastStartPack(!named || named === "auto" ? FAST_START_DEFAULT : named, requestedDay || undefined);

    if (runParam && runParam !== "auto" && !runParam.startsWith("synthetic:")) {
      if (runParam.startsWith("cities/") || /^openeridu-[a-z0-9-]+$/i.test(runParam)) {
        const sourceId = runParam.startsWith("cities/") ? runParam : `cities/${runParam}`;
        void loadResearchDayInternal(sourceId, requestedDay, false).catch(() => {});
        return;
      }
      if (runParam.startsWith("runs/")) {
        void loadResearchDayInternal(runParam, requestedDay, false).catch(() => {});
        return;
      }
    }

    // For `?run=auto` or named runs, start decoding immediately once `listAvailableRuns()` resolves
    void runsPromise
      .then((runs) => {
        if (!runs.length) return;
        const init = resolveInitialSource(runs, runParam || "auto");
        const targetDay = requestedDay > 0 ? requestedDay : init.defaultDay;
        if (
          init.sourceId &&
          !init.sourceId.startsWith("synthetic:") &&
          parseMaxedStyleCityId(init.sourceId) === null
        ) {
          void loadResearchDayInternal(init.sourceId, targetDay, false).catch(() => {});
        }
      })
      .catch(() => {});
  } catch {
    // Non-fatal prewarm
  }
}

/** Load one day of either a real exported run or a synthetic N=37/N=100/Maxed-Style benchmark. */
export async function loadResearchDay(
  sourceId: string,
  requestedDay: number,
  signal?: AbortSignal,
  prefetchAdjacent = true,
  onProgress?: RunLoadProgressCallback,
): Promise<ResearchDayFrame> {
  return loadResearchDayInternal(sourceId, requestedDay, prefetchAdjacent, signal, undefined, onProgress);
}

async function loadResearchDayInternal(
  sourceId: string,
  requestedDay: number,
  autoPrefetchNeighbors: boolean,
  signal?: AbortSignal,
  read?:DayReader,
  onProgress?: RunLoadProgressCallback,
): Promise<ResearchDayFrame> {
  if (signal?.aborted) throw makeAbortError();
  if (sourceId === "synthetic:n100") return generateSyntheticResearchFrame(100, requestedDay);
  if (sourceId === "synthetic:n37") return generateSyntheticResearchFrame(37, requestedDay);
  if (isImperialMonumentsShowcaseId(sourceId)) return generateImperialMonumentsShowcaseFrame(requestedDay);
  if (isClassicMaxedCityId(sourceId)) return generateClassicMaxCityFrame(requestedDay);

  let runs: RunOption[] = [];
  let resolvedId = sourceId;
  // Normalize known fast-start bare run names immediately so deep links NEVER block on `/runs.json` + corpus!
  const fastName = /^runs\/([^/]+)\/export$/.exec(resolvedId)?.[1] ?? resolvedId;
  const fastPackUrl = FAST_START_PACKS[fastName];
  if (fastPackUrl) {
    resolvedId = `runs/${fastName}/export`;
    if (!hasPackedRun(resolvedId)) registerPackedRunUrl(resolvedId, fastPackUrl);
  }
  if (sourceId === "auto") {
    runs = await listAvailableRuns();
    resolvedId = resolveAutoRunId(runs);
  } else if (!hasPackedRun(resolvedId)) {
    // A deep link (`/explore?run=<id>&day=<d>`) whose pack is not yet registered must see the catalog before
    // falling back to the observer files of a local export.
    runs = await (cachedRunsPromise ?? listAvailableRuns()).catch(() => [] as RunOption[]);
    const matched = runs.find(
      (r) => r.id === resolvedId || r.name === resolvedId || r.communitySlug === resolvedId || r.id === `cities/${resolvedId}`,
    );
    if (matched && !isCorpusOnlyRun(matched)) {
      resolvedId = matched.id;
    }
  }
  if (signal?.aborted) throw makeAbortError();
  if (resolvedId === "synthetic:n100") return generateSyntheticResearchFrame(100, requestedDay);
  if (resolvedId === "synthetic:n37") return generateSyntheticResearchFrame(37, requestedDay);
  if (isImperialMonumentsShowcaseId(resolvedId)) return generateImperialMonumentsShowcaseFrame(requestedDay);
  if (isClassicMaxedCityId(resolvedId)) return generateClassicMaxCityFrame(requestedDay);
  if (isCommunitySourceId(resolvedId)) {
    return loadCommunityDayInternal(resolvedId, requestedDay, autoPrefetchNeighbors, signal);
  }

  // Static `.epack` path: streaming zero-copy gunzip + worker-resident cache so Day 100 returns immediately
  // without 100-frame re-serialization or waiting for the other ninety-nine days of the run.
  if (hasPackedRun(resolvedId)) {
    const index = await loadPackedRunBundle(resolvedId, onProgress, requestedDay > 0 ? requestedDay : undefined);
    if (signal?.aborted) throw makeAbortError();
    const count = index.days.length;
    const maxDay = Math.max(1, index.manifest.committed_days || index.manifest.days || count);
    const day = requestedDay <= 0 ? Math.min(20, maxDay) : Math.max(1, Math.min(maxDay, Math.round(requestedDay)));
    const cacheKey = `${resolvedId}|${day}`;
    const cached = dayFrameCache.get(cacheKey);
    if (cached) {
      recordMemoryCacheHit();
      return cached;
    }
    onProgress?.({ phase: "hydrate", loadedBytes: 0, totalBytes: null, fraction: 1 });
    const meta = runs.find((r) => r.id === resolvedId);
    const runName = meta?.name ?? index.manifest.run_id ?? resolvedId;
    const expectedD100 = meta?.finalScore && meta.finalScore > 0 ? meta.finalScore : index.lastScore;
    const afterlifeRes = await loadRunAfterlifeResult(runName, {
      expectedD100Score: expectedD100,
      expectedTargetDay: 400,
    });
    const exact = index.days.indexOf(day);
    const slot = exact >= 0 ? exact : Math.max(0, Math.min(count - 1, day - 1));
    const frame = await hydratePackedDay(resolvedId, index, slot, afterlifeRes);
    markBootPhase("dayFrameResolved");
    return frame;
  }

  try {
    const run = await openCachedRun(resolvedId);
    if (signal?.aborted) throw makeAbortError();
    const maxDay = Math.max(1, run.manifest.committed_days || run.manifest.days || 1);
    const day = requestedDay <= 0 ? Math.min(20, maxDay) : Math.max(1, Math.min(maxDay, Math.round(requestedDay)));
    const cacheKey = `${resolvedId}|${day}`;
    const scheduleNextDay = () => {
      if (!autoPrefetchNeighbors || signal?.aborted) return;
      if (day < maxDay) {
        // Prefetch ONLY `day + 1` immediately (never `day - 1` -> ZERO hitch on Day 100!)
        setTimeout(() => prefetchResearchDay(resolvedId, day + 1), 0);
      }
    };

    const cached = dayFrameCache.get(cacheKey);
    if (cached) {
      recordMemoryCacheHit();
      if (cached.afterlifeResult?.status === "error") {
        const refreshedOk = afterlifeOkByRun.get(cached.runName.trim());
        if (refreshedOk) {
          cached.afterlifeResult = refreshedOk;
          cached.afterlife = refreshedOk.series ?? undefined;
        }
      }
      scheduleNextDay();
      return cached;
    }

    const cleanupLooseListener = () => {
      if (!onProgress) return;
      const set = looseProgressListeners.get(cacheKey);
      if (!set) return;
      set.delete(onProgress);
      if (set.size === 0) looseProgressListeners.delete(cacheKey);
    };
    if (onProgress) {
      let set = looseProgressListeners.get(cacheKey);
      if (!set) {
        set = new Set();
        looseProgressListeners.set(cacheKey, set);
      }
      set.add(onProgress);
    }

    // Always share an in-flight background prefetch (even when caller passes an AbortSignal),
    // racing only the caller's wait against `signal` so playback never duplicate-fetches `day + 1`.
    const existing = inFlightDayLoads.get(cacheKey);
    if (existing) {
      try {
        const frame = signal
          ? await new Promise<ResearchDayFrame>((resolve, reject) => {
              if (signal.aborted) {
                reject(makeAbortError());
                return;
              }
              const onAbort = () => reject(makeAbortError());
              signal.addEventListener("abort", onAbort, { once: true });
              existing.then(
                (val) => {
                  signal.removeEventListener("abort", onAbort);
                  resolve(val);
                },
                (err) => {
                  signal.removeEventListener("abort", onAbort);
                  reject(err);
                },
              );
            })
          : await existing;
        if (signal?.aborted) throw makeAbortError();
        scheduleNextDay();
        return frame;
      } finally {
        cleanupLooseListener();
      }
    }

    const loadPromise = (async () => {
      const meta = runs.find((r) => r.id === resolvedId);
      const runName = meta?.name ?? run.manifest.run_id ?? resolvedId;
      const cleanRunName = runName.trim();
      const isLiveSource =
        /(?:^|\/)live\/?$/i.test(resolvedId) ||
        meta?.status === "in progress" ||
        run.manifest.status === "in progress";
      const baseVersionTag = String(
        meta?.fingerprint ||
          run.manifest.fingerprint ||
          meta?.mtime ||
          `${run.manifest.committed_days ?? maxDay}:${run.manifest.score ?? 0}`,
      );
      const versionTag = isLiveSource
        ? `${baseVersionTag}:live:${run.manifest.committed_days ?? maxDay}`
        : baseVersionTag;
      const persistedKey = buildFrameCacheKey(resolvedId, versionTag, day);
      // L2 Persistent Browser IndexedDB Cache: instant ~2-4ms hit across reloads without streaming or AST walking!
      const persistedFrame = await readPersistedDayFrame(persistedKey);
      if (signal?.aborted) throw makeAbortError();
      if (persistedFrame && !persistedFrame.eventsUnavailable) {
        if (persistedFrame.afterlifeResult?.status === "error") {
          const refreshedOk = afterlifeOkByRun.get(cleanRunName);
          if (refreshedOk) {
            persistedFrame.afterlifeResult = refreshedOk;
            persistedFrame.afterlife = refreshedOk.series ?? undefined;
          }
        }
        dayFrameCache.set(cacheKey, persistedFrame);
        emitLooseProgress(cacheKey, { phase: "hydrate", loadedBytes: 0, totalBytes: null, fraction: 1 });
        markBootPhase("dayFrameResolved");
        return persistedFrame;
      }
      const summaryRows = Array.isArray(run.summary) ? run.summary : [];
      const summaryD100 = summaryRows.find((r) => r.day === maxDay)?.score;
      const expectedD100FromMeta =
        meta?.finalScore && meta.finalScore > 0
          ? meta.finalScore
          : summaryD100 && summaryD100 > 0
            ? summaryD100
            : undefined;
      // R33 (Sol P1 #1): Enforce exact protocol target `400` (NOT a floor!) so `{to: 401}` / `{to: 450}` is rejected as `exceeds_target_day`!
      const expectedTargetDay = 400;
      const priorAfterlifeErr = afterlifeLastErrorByRun.get(cleanRunName);
      const skipLiveAfterlife =
        isLiveSource &&
        (!meta?.afterlifeRegime || meta.afterlifeRegime === "none");
      const continuation=skipLiveAfterlife
        ? Promise.resolve<AfterlifeLoadResult>({status:"missing",series:null})
        : priorAfterlifeErr?Promise.resolve(priorAfterlifeErr)
        : loadRunAfterlifeResult(runName,{expectedD100Score:expectedD100FromMeta,expectedTargetDay});
      void continuation.catch(() => {});
      // Cold Dawn #2: Route BOTH intermediate AND final-day (`day === maxDay`) decodes through `day.worker.ts`
      // in parallel with continuation loading, returning authoritative `snapshotScore` for baseline validation!
      const effectiveReader: InternalDayReader | undefined = read ?? getDefaultDayReader();
      if (effectiveReader && !isLiveSource && typeof document !== "undefined") {
        // Relative exports resolve against the viewer document. A worker
        // runs under assets/ and would otherwise read a different archive.
        const publicBase = new URL(resolvePublicUrl("/"), document.baseURI).href;
        const isFinalDay = day === maxDay;
        const useWrapped = !read; // built-in reader always requests `{ frame, snapshotScore }`
        const workerReq: DayRequest = {
          kind: "day",
          source: resolvedId,
          name: runName,
          day,
          key: persistedKey,
          publicBase,
          manifest: run.manifest,
          summary: run.summary,
          afterlife: { status: "missing", series: null },
          ...(useWrapped ? { wrapResult: true } : {}),
          deferPersist: true,
          reportProgress: true,
        };
        const [rawWorkerOut, rawAfterlifeRes] = await Promise.all([
          effectiveReader(workerReq, (ev) => emitLooseProgress(cacheKey, ev)),
          continuation,
        ]);
        if (signal?.aborted) throw makeAbortError();
        if (rawWorkerOut) {
          const unwrappedFrame: ResearchDayFrame =
            "frame" in rawWorkerOut ? rawWorkerOut.frame : rawWorkerOut;
          const workerSnapshotScore: number | null =
            "frame" in rawWorkerOut
              ? rawWorkerOut.snapshotScore
              : typeof unwrappedFrame.score === "number" && Number.isFinite(unwrappedFrame.score)
                ? Math.round(unwrappedFrame.score)
                : null;
          if (
            unwrappedFrame &&
            unwrappedFrame.sourceId === resolvedId &&
            unwrappedFrame.day === day &&
            !unwrappedFrame.eventsUnavailable
          ) {
            const expectedD100 =
              isFinalDay && workerSnapshotScore !== null && workerSnapshotScore > 0
                ? workerSnapshotScore
                : expectedD100FromMeta;
            const afterlifeRes: AfterlifeLoadResult =
              rawAfterlifeRes.status === "ok" && rawAfterlifeRes.series
                ? {
                    status: "ok",
                    series: applyExpectedD100Baseline(
                      rawAfterlifeRes.series,
                      expectedD100,
                      expectedTargetDay,
                    ),
                  }
                : rawAfterlifeRes;
            unwrappedFrame.afterlifeResult = afterlifeRes;
            unwrappedFrame.afterlife = afterlifeRes.series ?? undefined;
            dayFrameCache.set(cacheKey, unwrappedFrame);
            writePersistedDayFrameIdle(persistedKey, unwrappedFrame);
            markBootPhase("dayFrameResolved");
            return unwrappedFrame;
          }
        }
        // Sprint 6 (F0): Attribute silent worker fallback explicitly in boot telemetry.
        recordWorkerFallbackUsed(true);
      }
      const [snapshot,evResult,rawAfterlifeRes]=await Promise.all([
        run.snapshot(day),loadDayEventsFast(resolvedId,run,day,signal),continuation,
      ]);
      if (signal?.aborted) throw makeAbortError();
      emitLooseProgress(cacheKey, { phase: "hydrate", loadedBytes: 0, totalBytes: null, fraction: 1 });
      const expectedD100 =
        day === maxDay && typeof snapshot.score === "number" && Number.isFinite(snapshot.score) && snapshot.score > 0
          ? Math.round(snapshot.score)
          : expectedD100FromMeta;
      const afterlifeRes: AfterlifeLoadResult =
        rawAfterlifeRes.status === "ok" && rawAfterlifeRes.series
          ? { status: "ok", series: applyExpectedD100Baseline(rawAfterlifeRes.series, expectedD100, expectedTargetDay) }
          : rawAfterlifeRes;
      // Derive `boardPost.updatedToday` deterministically from `day-N.jsonl` (`post_published`) so cold Day 100
      // and stepped Day 99 -> Day 100 ALWAYS produce 100% identical board post & speech bubble state!
      const frame = buildFrameFromRealDay(
        resolvedId,
        runName,
        run,
        day,
        snapshot,
        null,
        evResult.events,
        null,
      );
      frame.eventsUnavailable = evResult.eventsUnavailable;
      frame.eventsLoadError = evResult.eventsLoadError;
      frame.afterlifeResult = afterlifeRes;
      if (afterlifeRes.series) frame.afterlife = afterlifeRes.series;
      // Cache Act I frames cleanly in BOTH L3 RAM and L2 IndexedDB even if continuation failed,
      // while NEVER caching frames with unavailable day events so Retry immediately re-fetches!
      if (!evResult.eventsUnavailable) {
        dayFrameCache.set(cacheKey, frame);
        writePersistedDayFrameIdle(persistedKey, frame);
      }
      markBootPhase("dayFrameResolved");
      return frame;
    })();

    if (!signal) inFlightDayLoads.set(cacheKey, loadPromise);
    try {
      const frame = await loadPromise;
      scheduleNextDay();
      return frame;
    } finally {
      cleanupLooseListener();
      if (!signal && inFlightDayLoads.get(cacheKey) === loadPromise) inFlightDayLoads.delete(cacheKey);
    }
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) throw makeAbortError();
    if (err instanceof RunLoadError) throw err;
    const msg = err instanceof Error ? err.message : String(err ?? "Failed to load recorded run");
    throw new RunLoadError(resolvedId, requestedDay, msg);
  }
}

/** Resolve initial sourceId + flagship Day-100 landing day from available runs and requested query param. */
export function resolveInitialSource(
  runs: RunOption[],
  requested: string,
): { sourceId: string; defaultDay: number; corpusOnlyRunName?: string } {
  const req = requested.trim();
  if (req && req !== "auto") {
    if (isImperialMonumentsShowcaseId(req)) {
      return {
        sourceId: IMPERIAL_MONUMENTS_SHOWCASE_ID,
        defaultDay: 100,
      };
    }
    if (isClassicMaxedCityId(req)) {
      return {
        sourceId: CLASSIC_MAXED_CITY_ID,
        defaultDay: 100,
      };
    }
    const exact = runs.find(
      (r) => r.id === req || r.name === req || r.communitySlug === req || r.id === `cities/${req}`,
    );
    if (exact) {
      if (isCorpusOnlyRun(exact)) {
        return {
          sourceId: resolveAutoRunId(runs),
          defaultDay: 18,
          corpusOnlyRunName: exact.name,
        };
      }
      const isMaxStyle = parseMaxedStyleCityId(exact.id) !== null || isImperialMonumentsShowcaseId(exact.id);
      return {
        sourceId: exact.id,
        defaultDay: isMaxStyle ? 100 : exact.kind === "synthetic" ? 18 : Math.max(1, exact.days),
      };
    }
    if (req === "synthetic:n100" || req === "synthetic:n37") {
      return { sourceId: req, defaultDay: 18 };
    }
    return { sourceId: req, defaultDay: 100 };
  }
  const autoId = resolveAutoRunId(runs);
  const found = runs.find((r) => r.id === autoId);
  return {
    sourceId: autoId,
    defaultDay: found
      ? found.kind === "synthetic"
        ? 18
        : Math.max(1, found.days)
      : 18,
  };
}

// ---------------------------------------------------------------- Live Streaming Refresh & Coupled Runner API (C5-LR-1 & C5-LR-2)

export interface LiveRunRefreshResult {
  sourceId: string;
  prevCommittedDays: number;
  committedDays: number;
  targetDays: number;
  advanced: boolean;
  status: string;
  live: boolean;
  summary: DaySummary[];
  score: number;
  /** Set to `"runs/<name>/export"` when a watched live run's final export has landed on disk (C6-LR-3). */
  promotedExportId?: string;
  /** True when Act II (`machine_only.json`) is present for this run after completion (C6-LR-3). */
  afterlifeReady?: boolean;
}

/**
 * Incrementally refresh a live-streaming run's manifest & daily summary (`Run.refreshLive()`).
 * Invalidates day-level `dayFrameCache` entries ONLY when `committedDays` actually increases
 * (or when promoting `live -> export`), preserving immutable committed snapshots inside `Run`.
 */
export async function refreshLiveRunState(sourceId: string): Promise<LiveRunRefreshResult | null> {
  if (
    !sourceId ||
    sourceId === "auto" ||
    sourceId.startsWith("synthetic:") ||
    isCommunitySourceId(sourceId)
  ) {
    return null;
  }
  const run = await openCachedRun(sourceId);
  const refreshed = await run.refreshLive();
  const advanced = refreshed.committedDays > refreshed.prevCommittedDays;
  const isLiveBase = /(?:^|\/)live\/?$/i.test(sourceId);
  const completedNow =
    refreshed.status === "complete" ||
    (refreshed.targetDays > 0 && refreshed.committedDays >= refreshed.targetDays);
  let live = isLiveBase && !completedNow;

  const cleanName = (
    run.manifest.run_id ||
    (/^runs\/([^/]+)\//i.exec(sourceId)?.[1] ?? "")
  ).trim();

  if (advanced) {
    const prefix = `${sourceId}|`;
    for (const key of Array.from(dayFrameCache.keys())) {
      if (key.startsWith(prefix)) dayFrameCache.delete(key);
    }
    for (const key of Array.from(inFlightDayLoads.keys())) {
      if (key.startsWith(prefix)) inFlightDayLoads.delete(key);
    }
    if (cleanName) {
      afterlifeLastErrorByRun.delete(cleanName);
    }
  }

  let promotedExportId: string | undefined;
  let afterlifeReady = false;

  // C6-LR-3: Detect final `export/` & `machine_only.json` availability via `/runs.json?live=1` for seamless promotion!
  if (isLiveBase && completedNow) {
    const expectedExportId = sourceId.replace(/\/live\/?$/i, "/export");
    try {
      const freshCatalog = await refreshRunsCatalog();
      const match = freshCatalog.find(
        (r) => r.id === expectedExportId || (cleanName && r.name === cleanName && r.id.endsWith("/export")),
      );
      if (match && match.id.endsWith("/export")) {
        promotedExportId = match.id;
        live = false;
        afterlifeReady = Boolean(match.afterlifeRegime && match.afterlifeRegime !== "none");
      }
    } catch {
      // Non-fatal: still clear stale caches below
    }
    if (cleanName) {
      liveRunsWithoutAfterlife.delete(cleanName);
      catalogAfterlifeMetaByName.delete(cleanName);
      afterlifeRawCache.delete(cleanName);
      afterlifeLastErrorByRun.delete(cleanName);
    }
    const prefix = `${sourceId}|`;
    for (const key of Array.from(dayFrameCache.keys())) {
      if (key.startsWith(prefix)) dayFrameCache.delete(key);
    }
    if (expectedExportId !== sourceId) invalidateRunCache(expectedExportId);
  }

  return {
    sourceId,
    prevCommittedDays: refreshed.prevCommittedDays,
    committedDays: refreshed.committedDays,
    targetDays: refreshed.targetDays,
    advanced,
    status: promotedExportId ? "complete" : refreshed.status,
    live,
    summary: Array.isArray(run.summary) ? [...run.summary] : [],
    score: refreshed.score,
    ...(promotedExportId ? { promotedExportId } : {}),
    afterlifeReady,
  };
}

export interface RunnerCapabilities {
  localRunner: boolean;
  privateMode: boolean;
  pythonAvailable: boolean;
  activeLiveRuns: number;
  maxSeats: number;
  presets: ("castle" | "machines" | "full")[];
}

export interface RunnerJobInfo {
  id: string;
  runId: string;
  mode: "sandbox_bot" | "afterlife";
  bot: "steward" | "builder";
  seats: number;
  days: number;
  committedDays: number;
  seed: string;
  preset: "castle" | "machines" | "full";
  status: "starting" | "running" | "exporting" | "complete" | "stopped" | "failed";
  startedAt: string;
  updatedAt: string;
  score?: number;
  error?: string;
  logs: string[];
}

export interface LiveRunTailResponse {
  run: string;
  lines: string[];
  source: string | null;
  paceSecPerDay?: number | null;
  etaSeconds?: number | null;
  heartbeat?: {
    day?: number;
    seats?: number;
    pid?: number;
    codexWeeklyPctLeft?: number | null;
    freeRamGb?: number | null;
    updatedAt?: string;
  } | null;
}

export interface StartSandboxJobRequest {
  runId?: string;
  mode: "sandbox_bot";
  bot?: "steward" | "builder";
  seats: number;
  days: number;
  seed: string;
  preset: "castle" | "machines" | "full";
}

/** Detect whether the localhost ERiDU runner bridge is active (returns `localRunner: false` cleanly on static hosts). */
export async function fetchRunnerCapabilities(): Promise<RunnerCapabilities> {
  const fallback: RunnerCapabilities = {
    localRunner: false,
    privateMode: false,
    pythonAvailable: false,
    activeLiveRuns: 0,
    maxSeats: 20,
    presets: ["castle", "machines", "full"],
  };
  if (typeof fetch !== "function") return fallback;
  try {
    const res = await fetch(resolvePublicUrl("/api/capabilities"), { cache: "no-store" });
    if (!res.ok) return fallback;
    const data = (await res.json()) as Partial<RunnerCapabilities>;
    if (typeof data?.localRunner !== "boolean") return fallback;
    return {
      localRunner: data.localRunner,
      privateMode: Boolean(data.privateMode),
      pythonAvailable: Boolean(data.pythonAvailable),
      activeLiveRuns: typeof data.activeLiveRuns === "number" ? data.activeLiveRuns : 0,
      maxSeats: typeof data.maxSeats === "number" ? data.maxSeats : 20,
      presets: Array.isArray(data.presets) && data.presets.length > 0 ? data.presets : fallback.presets,
    };
  } catch {
    return fallback;
  }
}

export async function fetchRunnerJobs(): Promise<RunnerJobInfo[]> {
  if (typeof fetch !== "function") return [];
  try {
    const res = await fetch(resolvePublicUrl("/api/jobs"), { cache: "no-store" });
    if (!res.ok) return [];
    const data = (await res.json()) as { jobs?: RunnerJobInfo[] };
    return Array.isArray(data?.jobs) ? data.jobs : [];
  } catch {
    return [];
  }
}

/** Fetch bounded live runner log tail & heartbeat for an external on-disk run (returns `null` cleanly on static hosts / 404). */
export async function fetchLiveRunTail(runName: string): Promise<LiveRunTailResponse | null> {
  const clean = runName.trim();
  if (!clean || typeof fetch !== "function") return null;
  try {
    const res = await fetch(resolvePublicUrl(`/api/live-tail?run=${encodeURIComponent(clean)}`), {
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<LiveRunTailResponse>;
    if (!data || typeof data.run !== "string" || !Array.isArray(data.lines)) return null;
    return {
      run: data.run,
      lines: data.lines.map((l) => String(l)),
      source: typeof data.source === "string" ? data.source : null,
      paceSecPerDay: typeof data.paceSecPerDay === "number" && Number.isFinite(data.paceSecPerDay) ? data.paceSecPerDay : null,
      etaSeconds: typeof data.etaSeconds === "number" && Number.isFinite(data.etaSeconds) ? data.etaSeconds : null,
      heartbeat: data.heartbeat ?? null,
    };
  } catch {
    return null;
  }
}

export async function startSandboxJob(req: StartSandboxJobRequest): Promise<RunnerJobInfo> {
  const res = await fetch(resolvePublicUrl("/api/jobs/start"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(req),
  });
  const data = (await res.json().catch(() => ({}))) as { job?: RunnerJobInfo; error?: string };
  if (!res.ok || !data.job) {
    throw new Error(data.error || `Failed to start sandbox job (HTTP ${res.status})`);
  }
  return data.job;
}

/** Trigger a deterministic 0-LLM Act II machine continuation (`tools/machine_only.py`) on a completed run lacking `machine_only.json`. */
export async function startAfterlifeJob(runId: string, to = 400): Promise<RunnerJobInfo> {
  const clean = runId.trim();
  const res = await fetch(resolvePublicUrl("/api/jobs/afterlife"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ runId: clean, to }),
  });
  const data = (await res.json().catch(() => ({}))) as { job?: RunnerJobInfo; error?: string };
  if (!res.ok || !data.job) {
    throw new Error(data.error || `Failed to start Act II continuation (HTTP ${res.status})`);
  }
  liveRunsWithoutAfterlife.delete(clean);
  catalogAfterlifeMetaByName.delete(clean);
  afterlifeRawCache.delete(clean);
  afterlifeLastErrorByRun.delete(clean);
  return data.job;
}

export async function stopRunnerJob(jobId: string): Promise<RunnerJobInfo> {
  const res = await fetch(resolvePublicUrl(`/api/jobs/${encodeURIComponent(jobId)}/stop`), {
    method: "POST",
  });
  const data = (await res.json().catch(() => ({}))) as { job?: RunnerJobInfo; error?: string };
  if (!res.ok || !data.job) {
    throw new Error(data.error || `Failed to stop sandbox job (HTTP ${res.status})`);
  }
  return data.job;
}
