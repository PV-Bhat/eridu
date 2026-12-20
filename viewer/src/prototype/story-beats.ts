/**
 * Project ERiDU — Pure Story Beat Derivation Engine
 *
 * Transforms consecutive real simulation frames (`prev -> cur`) into ranked,
 * evidence-grounded `StoryBeat` objects consumed by the Director, Chronicle,
 * Timeline scrubber, and Soundscape.
 *
 * Non-negotiable laws:
 *   1. Zero fabricated drama — every beat carries a real `evidence` string.
 *   2. Causality — rewinding (`cur.day <= prev.day`) returns `[]`.
 *   3. Human copy — never emit `0-LLM`, `P0`, `C7-SK-1`, `resolver`, `afterlife`, or `IVA`.
 *   4. Determinism — identical inputs always yield byte-identical output.
 *   5. Performance — `< 2 ms` on N = 20 agents.
 */

import { agentName } from "../names";
import { getAgentColorIdentity } from "./agent-palette";
import { fmtStat } from "./brand";
import type { AfterlifeSeries, AgentDistrictData, ResearchDayFrame } from "./types";

export type BeatKind =
  | "castle_up"
  | "monument_done"
  | "monument_started"
  | "first_guild"
  | "rank_change"
  | "wealth_cross"
  | "tower_rises"
  | "trade_boom"
  | "policy_surge"
  | "board_post"
  | "agent_wakes"
  | "inference_shutoff"
  | "machine_multiple"
  | "machine_stall"
  | "seek_summary";

export interface BeatFocus {
  kind: "seat" | "castle" | "world";
  seat?: string;
  pos?: [number, number, number];
  radius?: number;
}

export interface StoryBeat {
  id: string;
  day: number;
  kind: BeatKind;
  salience: number;
  title: string;
  line: string;
  seat?: string;
  focus: BeatFocus;
  evidence: string;
}

export interface DeriveBeatsOptions {
  /** Trailing cart counts from up to the last 3 days (used for `trade_boom`). */
  trailingCartCounts?: readonly number[];
  /** Active followed seat ID (enables `agent_wakes` in Follow mode only). */
  followSeat?: string | null;
  /** Optional set of seats that previously held a guild hall (city-wide first check). */
  knownGuildSeats?: ReadonlySet<string>;
  /** Optional last established leader seat for rank hysteresis (anti ping-pong). */
  lastLeaderSeat?: string | null;
}

const WEALTH_THRESHOLDS = [10_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000] as const;
const MACHINE_MULTIPLES = [2, 3, 5, 10, 20] as const;

function clampText(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}

function makeId(runName: string, day: number, kind: BeatKind, seat?: string): string {
  return `${runName}:${day}:${kind}:${seat ?? ""}`;
}

function humanAgentName(a: AgentDistrictData): string {
  const idLabel = agentName(a.seat);
  const rawDisplay = (a.displayName ?? "").trim();
  const isBareSeat =
    !rawDisplay ||
    rawDisplay === a.seat ||
    rawDisplay === idLabel ||
    /^Agent-\d+$/i.test(rawDisplay) ||
    /^S\d+$/i.test(rawDisplay);
  const name = isBareSeat ? getAgentColorIdentity(a.seat, a.index ?? 0).nickname : rawDisplay;
  return name === idLabel ? name : `${name} (${idLabel})`;
}

function topAgentByWealth(agents: readonly AgentDistrictData[]): AgentDistrictData | null {
  if (!agents.length) return null;
  let best = agents[0]!;
  for (let i = 1; i < agents.length; i++) {
    const a = agents[i]!;
    if (
      a.wealth > best.wealth ||
      (a.wealth === best.wealth && a.index < best.index)
    ) {
      best = a;
    }
  }
  return best;
}

function formatThreshold(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`;
  return `${Math.round(n / 1000)}k`;
}

/**
 * Pure derivation of ranked `StoryBeat` objects from two consecutive real frames.
 * Returns `[]` on identical frames, null previous frame, or rewind (`cur.day <= prev.day`).
 */
export function deriveBeats(
  prev: ResearchDayFrame | null,
  cur: ResearchDayFrame,
  options?: DeriveBeatsOptions,
): StoryBeat[] {
  if (!prev) return [];
  if (cur.day <= prev.day) return [];

  const beats: StoryBeat[] = [];
  const runName = cur.runName || cur.sourceId || "run";
  const day = cur.day;

  const prevAgentsBySeat = new Map<string, AgentDistrictData>();
  let prevCityHadGuild = Boolean(options?.knownGuildSeats && options.knownGuildSeats.size > 0);
  for (const a of prev.agents) {
    prevAgentsBySeat.set(a.seat, a);
    if (a.guildHallCount > 0) prevCityHadGuild = true;
  }

  // 1. Castle upgrade (salience 1.00)
  const prevCastleLvl = prev.castle?.level ?? 0;
  const curCastleLvl = cur.castle?.level ?? 0;
  if (curCastleLvl > prevCastleLvl) {
    const leader = topAgentByWealth(cur.agents);
    const line = leader
      ? `${humanAgentName(leader)} leads at ${fmtStat(leader.wealth)} as the citadel climbs.`
      : `City score reached ${fmtStat(cur.score)} on Day ${day}.`;
    beats.push({
      id: makeId(runName, day, "castle_up"),
      day,
      kind: "castle_up",
      salience: 1.0,
      title: clampText(`Castle rises to Level ${curCastleLvl}`, 42),
      line: clampText(line, 90),
      focus: { kind: "castle", radius: 26 },
      evidence: `castle.level ${prevCastleLvl}→${curCastleLvl}`,
    });
  }

  // 2. Day 100 / Act I end — "The Last Thought" (salience 1.00)
  // Every agent mind in the city stops at the end of Act I — use cur.agentCount (not awakeCount).
  if (prev.day < cur.totalDays && cur.day === cur.totalDays) {
    const mindsCount = cur.agentCount > 0 ? cur.agentCount : cur.agents.length;
    beats.push({
      id: makeId(runName, day, "inference_shutoff"),
      day,
      kind: "inference_shutoff",
      salience: 1.0,
      title: clampText(`Day ${cur.totalDays} — the last thought`, 42),
      line: clampText(`${mindsCount} minds go quiet. ${fmtStat(cur.totalPolicies)} programs keep running.`, 90),
      focus: { kind: "world", radius: 60 },
      evidence: `day ${prev.day}→${cur.day} == totalDays ${cur.totalDays}`,
    });
  }

  // 3. Monument completed (salience 0.95)
  const prevMonBuilt = new Set(prev.castle?.monumentsBuilt ?? []);
  for (const name of cur.castle?.monumentsBuilt ?? []) {
    if (!prevMonBuilt.has(name)) {
      beats.push({
        id: makeId(runName, day, "monument_done", name),
        day,
        kind: "monument_done",
        salience: 0.95,
        title: clampText(`${name} completed`, 42),
        line: clampText(`The valley finished ${name} on Day ${day}.`, 90),
        focus: { kind: "castle", radius: 28 },
        evidence: `castle.monumentsBuilt +${name}`,
      });
    }
  }

  // 4. First guild hall (salience 0.80 for city's first, 0.48 for later agents = 0.80 * 0.6)
  let cityGuildClaimed = prevCityHadGuild;
  const sortedCurAgents = [...cur.agents].sort((a, b) => a.index - b.index || a.seat.localeCompare(b.seat));
  for (const a of sortedCurAgents) {
    const p = prevAgentsBySeat.get(a.seat);
    const prevGuilds = p?.guildHallCount ?? 0;
    if (prevGuilds === 0 && a.guildHallCount >= 1) {
      const isCityFirst = !cityGuildClaimed;
      cityGuildClaimed = true;
      const sal = isCityFirst ? 0.8 : 0.48;
      beats.push({
        id: makeId(runName, day, "first_guild", a.seat),
        day,
        kind: "first_guild",
        salience: sal,
        title: clampText(isCityFirst ? `First guild founded` : `${humanAgentName(a)} raises a guild`, 42),
        line: clampText(`${humanAgentName(a)} built a guild hall on Day ${day} (${fmtStat(a.wealth)} wealth).`, 90),
        seat: a.seat,
        focus: { kind: "seat", seat: a.seat, radius: 18 },
        evidence: `agent[${a.seat}].guildHallCount 0→${a.guildHallCount}`,
      });
    }
  }

  // 5. Rank #1 change (salience 0.75) — require day >= 3 and >= 1% lead margin over previous leader's current wealth
  const prevLeader = topAgentByWealth(prev.agents);
  const curLeader = topAgentByWealth(cur.agents);
  const refLeaderSeat = options?.lastLeaderSeat ?? prevLeader?.seat ?? null;
  if (day >= 3 && curLeader && refLeaderSeat && curLeader.seat !== refLeaderSeat) {
    const prevLeaderInCur = cur.agents.find((a) => a.seat === refLeaderSeat);
    const prevLeaderWealth = prevLeaderInCur?.wealth ?? prevLeader?.wealth ?? 0;
    const prevLeaderName = prevLeaderInCur ? humanAgentName(prevLeaderInCur) : (prevLeader ? humanAgentName(prevLeader) : refLeaderSeat);
    const marginOk = prevLeaderWealth <= 0
      ? curLeader.wealth > 0
      : curLeader.wealth >= prevLeaderWealth * 1.01;
    if (marginOk) {
      beats.push({
        id: makeId(runName, day, "rank_change", curLeader.seat),
        day,
        kind: "rank_change",
        salience: 0.75,
        title: clampText(`${humanAgentName(curLeader)} takes the lead`, 42),
        line: clampText(`${humanAgentName(curLeader)} overtakes ${prevLeaderName} — ${fmtStat(curLeader.wealth)} vs ${fmtStat(prevLeaderWealth)}.`, 90),
        seat: curLeader.seat,
        focus: { kind: "seat", seat: curLeader.seat, radius: 20 },
        evidence: `leader ${refLeaderSeat}→${curLeader.seat}`,
      });
    }
  }

  // 6. Wealth milestone threshold crossing (salience 0.70)
  for (let i = WEALTH_THRESHOLDS.length - 1; i >= 0; i--) {
    const th = WEALTH_THRESHOLDS[i]!;
    if (prev.score < th && cur.score >= th) {
      beats.push({
        id: makeId(runName, day, "wealth_cross"),
        day,
        kind: "wealth_cross",
        salience: 0.7,
        title: clampText(`Valley crosses ${formatThreshold(th)}`, 42),
        line: clampText(`Combined output reached ${fmtStat(cur.score)} on Day ${day}.`, 90),
        focus: { kind: "world", radius: 54 },
        evidence: `score ${fmtStat(prev.score)}→${fmtStat(cur.score)} (>=${th})`,
      });
      break;
    }
  }

  // 7. Monument started (salience 0.60)
  const prevMonProg = new Set(prev.castle?.monumentsInProgress ?? []);
  for (const name of cur.castle?.monumentsInProgress ?? []) {
    if (!prevMonProg.has(name)) {
      beats.push({
        id: makeId(runName, day, "monument_started", name),
        day,
        kind: "monument_started",
        salience: 0.6,
        title: clampText(`Ground broken: ${name}`, 42),
        line: clampText(`Construction began on ${name} on Day ${day}.`, 90),
        focus: { kind: "castle", radius: 26 },
        evidence: `castle.monumentsInProgress +${name}`,
      });
    }
  }

  // 8. Trade boom (salience 0.60): carts >= 1.6 × trailing 3-day mean AND >= 6
  const curCarts = cur.carts?.length ?? 0;
  const trailing = options?.trailingCartCounts;
  const trailingMean = trailing && trailing.length > 0
    ? trailing.reduce((s, v) => s + v, 0) / trailing.length
    : (prev.carts?.length ?? 0);
  if (curCarts >= 6 && trailingMean > 0 && curCarts >= trailingMean * 1.6) {
    beats.push({
      id: makeId(runName, day, "trade_boom"),
      day,
      kind: "trade_boom",
      salience: 0.6,
      title: clampText(`Trade boom across the valley`, 42),
      line: clampText(`${curCarts} carts on the roads — up from ${trailingMean.toFixed(1)} avg.`, 90),
      focus: { kind: "world", radius: 48 },
      evidence: `carts.length ${trailingMean.toFixed(1)}→${curCarts}`,
    });
  }

  // 9. Policy surge (salience 0.55): totalPolicies up by >= 8
  const polDelta = (cur.totalPolicies ?? 0) - (prev.totalPolicies ?? 0);
  if (polDelta >= 8) {
    beats.push({
      id: makeId(runName, day, "policy_surge"),
      day,
      kind: "policy_surge",
      salience: 0.55,
      title: clampText(`+${polDelta} new programs written`, 42),
      line: clampText(`Citizens expanded active automation to ${fmtStat(cur.totalPolicies)} programs.`, 90),
      focus: { kind: "world", radius: 48 },
      evidence: `totalPolicies ${prev.totalPolicies}→${cur.totalPolicies} (+${polDelta})`,
    });
  }

  // 10. Tower / maxHouseLevel rises (salience 0.50)
  const prevTowerIds = new Set((prev.towers ?? []).map((t) => `${t.ownerSeat}:${t.id}`));
  let emittedTower = false;
  for (const t of cur.towers ?? []) {
    const key = `${t.ownerSeat}:${t.id}`;
    if (!prevTowerIds.has(key)) {
      const owner = cur.agents.find((a) => a.seat === t.ownerSeat);
      beats.push({
        id: makeId(runName, day, "tower_rises", t.ownerSeat),
        day,
        kind: "tower_rises",
        salience: 0.5,
        title: clampText(`A new tower rises`, 42),
        line: clampText(`${owner ? humanAgentName(owner) : t.ownerSeat} raised a Tier ${t.tier} tower (Level ${t.level}).`, 90),
        seat: t.ownerSeat,
        focus: { kind: "seat", seat: t.ownerSeat, radius: 18 },
        evidence: `towers +${t.id}`,
      });
      emittedTower = true;
      break;
    }
  }
  if (!emittedTower) {
    for (const a of sortedCurAgents) {
      const p = prevAgentsBySeat.get(a.seat);
      if (p && a.maxHouseLevel > p.maxHouseLevel) {
        beats.push({
          id: makeId(runName, day, "tower_rises", a.seat),
          day,
          kind: "tower_rises",
          salience: 0.5,
          title: clampText(`${humanAgentName(a)} hits Level ${a.maxHouseLevel}`, 42),
          line: clampText(`Homes in ${humanAgentName(a)}'s quarter grew to Level ${a.maxHouseLevel}.`, 90),
          seat: a.seat,
          focus: { kind: "seat", seat: a.seat, radius: 18 },
          evidence: `agent[${a.seat}].maxHouseLevel ${p.maxHouseLevel}→${a.maxHouseLevel}`,
        });
        break;
      }
    }
  }

  // 11. Notice board post (salience 0.40) — verbatim quote, <= 90 chars
  for (const a of sortedCurAgents) {
    const post = a.boardPost;
    if (!post || !post.text) continue;
    const prevPost = prevAgentsBySeat.get(a.seat)?.boardPost;
    if (!prevPost || prevPost.version !== post.version || prevPost.text !== post.text) {
      beats.push({
        id: makeId(runName, day, "board_post", a.seat),
        day,
        kind: "board_post",
        salience: 0.4,
        title: clampText(`${humanAgentName(a)} posts to the board`, 42),
        line: clampText(`“${post.text}”`, 90),
        seat: a.seat,
        focus: { kind: "seat", seat: a.seat, radius: 16 },
        evidence: `boardPost[${a.seat}].v${prevPost?.version ?? 0}→v${post.version}`,
      });
      break;
    }
  }

  // 12. Agent wakes (salience 0.30) — Follow mode only
  if (options?.followSeat) {
    const a = cur.agents.find((x) => x.seat === options.followSeat);
    const p = prevAgentsBySeat.get(options.followSeat);
    if (a && p && !p.awake && a.awake && a.wakeCause) {
      beats.push({
        id: makeId(runName, day, "agent_wakes", a.seat),
        day,
        kind: "agent_wakes",
        salience: 0.3,
        title: clampText(`${humanAgentName(a)} wakes up`, 42),
        line: clampText(a.wakeCause, 90),
        seat: a.seat,
        focus: { kind: "seat", seat: a.seat, radius: 16 },
        evidence: `agent[${a.seat}].awake false→true`,
      });
    }
  }

  // Deterministic sort: salience desc, then kind asc, then id asc
  beats.sort((a, b) => b.salience - a.salience || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
  return beats;
}

/**
 * Summarize a forward multi-day seek (`to.day - from.day > 1`) into a single calm chronicle line.
 * Returns `null` on rewinds (`to.day <= from.day`) or 1-day steps (Law 2: causality).
 */
export function summarizeSeek(from: ResearchDayFrame, to: ResearchDayFrame): StoryBeat | null {
  const diff = to.day - from.day;
  if (diff <= 1) return null;

  const runName = to.runName || to.sourceId || "run";
  const parts: string[] = [];

  const fromCastleLvl = from.castle?.level ?? 0;
  const toCastleLvl = to.castle?.level ?? 0;
  if (toCastleLvl > fromCastleLvl) parts.push(`castle rose to Level ${toCastleLvl}`);

  const prevLeader = topAgentByWealth(from.agents);
  const curLeader = topAgentByWealth(to.agents);
  if (prevLeader && curLeader && prevLeader.seat !== curLeader.seat) {
    parts.push(`${humanAgentName(curLeader)} took the lead`);
  }

  const polDelta = (to.totalPolicies ?? 0) - (from.totalPolicies ?? 0);
  if (polDelta > 0) parts.push(`+${polDelta} programs`);

  const heading = `${diff} days later`;
  const line = parts.length > 0
    ? parts.join(", ")
    : `${diff} days later — output ${fmtStat(from.score)} → ${fmtStat(to.score)}`;

  return {
    id: makeId(runName, to.day, "seek_summary", `seek-${from.day}`),
    day: to.day,
    kind: "seek_summary",
    salience: 0.2,
    title: clampText(heading, 42),
    line: clampText(line, 90),
    focus: { kind: "world", radius: 56 },
    evidence: `seek day ${from.day}→${to.day}`,
  };
}

/**
 * Derive real Act II ("running on code alone") milestone beats from an `AfterlifeSeries`.
 * Returns `[]` on rewind (`day <= prevDay`).
 */
export function deriveMachineBeats(
  series: AfterlifeSeries,
  prevDay: number,
  day: number,
): StoryBeat[] {
  if (day <= prevDay || !series.points.length) return [];
  const runName = series.runName || "run";
  const d100 = series.d100Score;

  const prevPt = series.points.find((p) => p.day === prevDay)
    ?? [...series.points].reverse().find((p) => p.day <= prevDay)
    ?? null;
  const curPt = series.points.find((p) => p.day === day)
    ?? [...series.points].reverse().find((p) => p.day <= day)
    ?? null;
  if (!curPt) return [];

  const beats: StoryBeat[] = [];
  const prevScore = prevPt?.score ?? d100;

  if (d100 > 0) {
    for (let i = MACHINE_MULTIPLES.length - 1; i >= 0; i--) {
      const m = MACHINE_MULTIPLES[i]!;
      const threshold = d100 * m;
      if (prevScore < threshold && curPt.score >= threshold) {
        beats.push({
          id: makeId(runName, day, "machine_multiple", `x${m}`),
          day,
          kind: "machine_multiple",
          salience: 0.8,
          title: clampText(`×${m} since the minds went quiet`, 42),
          line: clampText(`Running on code alone, the valley reached ${fmtStat(curPt.score)} on Day ${day}.`, 90),
          focus: { kind: "world", radius: 58 },
          evidence: `score/d100 ${(prevScore / d100).toFixed(2)}→${(curPt.score / d100).toFixed(2)}`,
        });
        break;
      }
    }
  }

  if (series.regime === "stalled" && day >= series.lastDay && prevDay < series.lastDay) {
    beats.push({
      id: makeId(runName, day, "machine_stall"),
      day,
      kind: "machine_stall",
      salience: 0.5,
      title: clampText(`Growth slows to a halt`, 42),
      line: clampText(`By Day ${series.lastDay}, the running code leveled off at ${fmtStat(series.lastScore)}.`, 90),
      focus: { kind: "world", radius: 56 },
      evidence: `regime=stalled day=${series.lastDay}`,
    });
  }

  beats.sort((a, b) => b.salience - a.salience || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
  return beats;
}

/**
 * Batch extract all deduplicated, chronological `StoryBeat` objects from a
 * sequence of real simulation frames (and optional Act II `AfterlifeSeries`).
 */
export function extractRunStoryBeats(
  frames: readonly ResearchDayFrame[],
  afterlife?: AfterlifeSeries | null,
): StoryBeat[] {
  const sorted = [...frames].sort(
    (a, b) =>
      a.day - b.day ||
      (a.runName || a.sourceId || "").localeCompare(b.runName || b.sourceId || ""),
  );

  const collected: StoryBeat[] = [];
  const seenIds = new Set<string>();
  const trailingCartCounts: number[] = [];
  const knownGuildSeats = new Set<string>();
  let lastLeaderSeat: string | null = null;

  const pushUnique = (beat: StoryBeat): void => {
    if (seenIds.has(beat.id)) return;
    seenIds.add(beat.id);
    collected.push(beat);
  };

  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i]!;
    if (i > 0) {
      const prev = sorted[i - 1]!;
      const dayBeats = deriveBeats(prev, cur, {
        trailingCartCounts,
        knownGuildSeats,
        lastLeaderSeat,
      });
      for (const b of dayBeats) {
        pushUnique(b);
        if (b.kind === "rank_change" && b.seat) {
          lastLeaderSeat = b.seat;
        }
      }
    }

    for (const a of cur.agents) {
      if (a.guildHallCount > 0) knownGuildSeats.add(a.seat);
    }
    if (lastLeaderSeat === null) {
      const leader = topAgentByWealth(cur.agents);
      if (leader) lastLeaderSeat = leader.seat;
    }

    trailingCartCounts.push(cur.carts?.length ?? 0);
    if (trailingCartCounts.length > 3) {
      trailingCartCounts.shift();
    }
  }

  if (afterlife && afterlife.points.length > 0) {
    const pts = [...afterlife.points].sort((a, b) => a.day - b.day);
    const lastAct1Day = sorted.length > 0 ? sorted[sorted.length - 1]!.day : pts[0]!.day;
    let prevDay = pts[0]!.day;
    for (let i = 1; i < pts.length; i++) {
      const curDay = pts[i]!.day;
      if (curDay <= prevDay) continue;
      if (curDay < lastAct1Day) {
        prevDay = curDay;
        continue;
      }
      const mBeats = deriveMachineBeats(afterlife, prevDay, curDay);
      for (const b of mBeats) pushUnique(b);
      prevDay = curDay;
    }
  }

  collected.sort(
    (a, b) =>
      a.day - b.day ||
      b.salience - a.salience ||
      a.kind.localeCompare(b.kind) ||
      a.id.localeCompare(b.id),
  );
  return collected;
}
