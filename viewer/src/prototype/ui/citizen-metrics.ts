/**
 * Project ERiDU — Canonical Single-Source-of-Truth Citizen & Civic Helpers
 * Shared across East Folio (AgentInspectorDrawer), CivilizationHub Parade & Dossier,
 * and BuildingInspectorCard so metrics, roles, and monument titles NEVER drift.
 */

import type { AgentDistrictData, BuildingRole, RoleAggregate } from "../types";

export interface CanonicalAutomationStats {
  /** Automation percentage 0..100 for the active day (null only if awake with 0 recorded ops & 0 policies). */
  pct: number;
  /** Number of policy firings on `day`. */
  firedToday: number;
  /** Number of applied (non-refused) manual actions on `day`. */
  manualToday: number;
  /** Number of refused actions on `day`. */
  refusalsToday: number;
  /** Denominator: firedToday + manualToday. */
  totalOps: number;
  /** Total active compiled policies. */
  policyCount: number;
  /** True when `pct` comes directly from day activity (vs sleeping automated fallback). */
  fromDayActivity: boolean;
}

/**
 * Single authoritative day-scoped automation calculation used identically
 * in East Folio (`AgentInspectorDrawer`) and Citizens Hub (`CivilizationHub`).
 * Denominator = applied manual actions on `day` + policy firings on `day`
 * (refused attempts are counted separately as `refusalsToday`, never inflating manual work).
 */
export function computeCanonicalAutomation(
  agent: Pick<AgentDistrictData, "recentActions" | "firingsToday" | "refusalsToday" | "policyCount" | "awake">,
  day: number,
): CanonicalAutomationStats {
  const todayActions = (agent.recentActions ?? []).filter((a) => a.day === day);
  const manualToday = todayActions.filter((a) => a.source === "hand" && a.kind !== "refused" && !a.reason).length;
  const firedToday = Math.max(0, agent.firingsToday ?? 0);
  const refusalsToday = Math.max(0, agent.refusalsToday ?? 0);
  const policyCount = Math.max(0, agent.policyCount ?? 0);
  const totalOps = manualToday + firedToday;

  if (totalOps > 0) {
    return {
      pct: Math.min(100, Math.max(0, Math.round((firedToday / totalOps) * 100))),
      firedToday,
      manualToday,
      refusalsToday,
      totalOps,
      policyCount,
      fromDayActivity: true,
    };
  }
  const sleepingAuto = policyCount > 0 && !agent.awake ? 100 : 0;
  return {
    pct: sleepingAuto,
    firedToday,
    manualToday,
    refusalsToday,
    totalOps: 0,
    policyCount,
    fromDayActivity: false,
  };
}

/**
 * Single authoritative citizen guild/archetype title used identically across
 * East Folio, Citizens Parade, and Citizen Dossier (eliminates Master Mason vs Weaver drift).
 */
export function deriveCanonicalCitizenRole(
  agent: Pick<AgentDistrictData, "archetype" | "roles" | "guildHallCount">,
): string {
  if (agent.archetype && agent.archetype.trim()) return agent.archetype.trim();
  const r = agent.roles ?? ({} as Partial<Record<BuildingRole, RoleAggregate>>);
  const gh = r["guild hall"];
  if ((gh && gh.maxLevel >= 3) || (agent.guildHallCount ?? 0) >= 3) return "Grand Guildmaster";
  if ((gh && gh.count >= 2) || (agent.guildHallCount ?? 0) >= 2) return "Guild Architect";

  const chains: Array<{ label: string; master: string; count: number; maxLevel: number }> = [
    { label: "Vintner", master: "Master Vintner", count: r.winery?.count ?? 0, maxLevel: r.winery?.maxLevel ?? 0 },
    {
      label: "Grain Steward",
      master: "Master Baker",
      count: (r.farm?.count ?? 0) + (r.bakery?.count ?? 0),
      maxLevel: Math.max(r.farm?.maxLevel ?? 0, r.bakery?.maxLevel ?? 0),
    },
    {
      label: "Clothier",
      master: "Master Weaver",
      count: (r["flax field"]?.count ?? 0) + (r.weavery?.count ?? 0),
      maxLevel: Math.max(r["flax field"]?.maxLevel ?? 0, r.weavery?.maxLevel ?? 0),
    },
    {
      label: "Brickmaker",
      master: "Master Mason",
      count: (r["clay pit"]?.count ?? 0) + (r.kiln?.count ?? 0),
      maxLevel: Math.max(r["clay pit"]?.maxLevel ?? 0, r.kiln?.maxLevel ?? 0),
    },
    {
      label: "Master Joiner",
      master: "Timber Baron",
      count: (r.woodlot?.count ?? 0) + (r.joinery?.count ?? 0),
      maxLevel: Math.max(r.woodlot?.maxLevel ?? 0, r.joinery?.maxLevel ?? 0),
    },
  ]
    .filter((c) => c.count > 0)
    .sort((a, b) => b.count - a.count || b.maxLevel - a.maxLevel);

  if (chains[0]) return chains[0].maxLevel >= 3 ? chains[0].master : chains[0].label;
  if (gh && gh.count > 0) return "Guild Architect";
  if ((r.house?.count ?? 0) > 0 || (r["great house"]?.count ?? 0) > 0) return "Homesteader";
  return "Unsettled Pioneer";
}

/**
 * Format raw monument / building identifiers (`greatHouse`, `townHall`, `watchtower`, `clay_pit`)
 * into clean archival Title Case (`Great House`, `Town Hall`, `Watchtower`, `Clay Pit`).
 */
export function formatArchivalTitle(raw: string): string {
  return String(raw || "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}
