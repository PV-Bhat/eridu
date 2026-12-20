/**
 * Project ERiDU — Studio Coastal Shot Picker (`studio/camera-presets/coastal-shot-picker.tsx`)
 *
 * Dawn-themed archival shot card grid with miniature SVG framing wireframes
 * (rule-of-thirds reticles, horizon sightlines, and per-shot coastal silhouettes),
 * live `coastalPlan(N)` distance scaling, `Apply camera`, and 1-click
 * `Export Storyboard JSON` for `eridu-cinema-render`.
 *
 * Palette & Copy Rules (Blueprint §0 + Owner Dawn Override #423):
 *   - Archival Parchment (#f5efe3 / #faf6ee) & Nocturnal Folio (#121826 / #182033)
 *   - 1px hairlines, radius <= 6px, Newsreader / Inter / IBM Plex Mono
 *   - Strictly ONE Dawn Orange (#f08a45) fill CTA on screen (active shot's Apply camera)
 *   - Kiln Vermilion (#994226 / #d47652) reserved strictly for Act II record notices
 *   - Zero coral, zero pills, zero uppercase transforms, zero pulsing dots
 */

import type { JSX } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import { ATMOSPHERE_IDS, type AtmosphereId } from "../../living-city";
import type { EriduStoryboardV1 } from "../../storyboard";
import { coastalPlan, type WorldPlan } from "../../world-plan";
import {
  buildCinemaRenderCommandForShot,
  COASTAL_SHOT_CATEGORIES,
  COASTAL_SHOT_LIBRARY,
  DAWN_ATMOSPHERE_META,
  exportCoastalShotStoryboard,
  filterCoastalShots,
  formatCoastalAnchorLabel,
  formatCoastalShotFilename,
  resolveCoastalShotCamera,
  serializeCoastalStoryboardJson,
  type CoastalShotFilterCategory,
  type CoastalShotPreset,
  type ResolvedCoastalShotCamera,
} from "./coastal-shot-library";
import "./coastal-shot-picker.css";

export interface CoastalShotPickerProps {
  /** Currently active shot preset ID (defaults to first visible shot). */
  activeShotId?: string | null;
  /** Number of agent seats N used to resolve `coastalPlan(N)` camera ranges. */
  nSeats?: number;
  /** Maximum district built radius rho for `coastalPlan(N, rho)` (default 38). */
  maxBuiltRadius?: number;
  /** World seed for `coastalPlan(N, rho, seed)` (default 1337). */
  seed?: number;
  /** Optional pre-built WorldPlan override. */
  worldPlan?: WorldPlan;
  /** Run ID stamped into exported `EriduStoryboardV1` JSON. */
  runId?: string;
  /** Optional seat override applied to seat-anchored shots (e.g. `"Agent-17"`). */
  focusSeat?: string;
  /** Resolution preset for exported storyboards (`"4k"` or `"1080p"`, default `"4k"`). */
  exportPreset?: "1080p" | "4k";
  /** Optional theme override (`"light"` Archival Parchment or `"dark"` Nocturnal Folio). */
  theme?: "light" | "dark";
  /** Invoked when the user clicks `Apply camera` on a shot card. */
  onApplyShot: (shot: CoastalShotPreset, resolved: ResolvedCoastalShotCamera) => void;
  /** Invoked when the user clicks `Export Storyboard JSON` on a shot card. */
  onExportStoryboard: (
    storyboard: EriduStoryboardV1,
    json: string,
    shot: CoastalShotPreset,
    filename: string,
  ) => void;
  /** Optional close callback (also triggered by Escape). */
  onClose?: () => void;
}

const VIEW_W = 240;
const VIEW_H = 135;

function formatFov(fov: readonly [number, number]): string {
  return fov[0] === fov[1] ? `${fov[0]}°` : `${fov[0]}→${fov[1]}°`;
}

function formatDaySpan(day: CoastalShotPreset["day"]): string {
  if (typeof day === "number") return `Day ${day}`;
  return `Days ${day.from}–${day.to}`;
}

function formatDistRange(dist: readonly [number, number]): string {
  const a = Math.round(dist[0]);
  const b = Math.round(dist[1]);
  return a === b ? `${a}m` : `${a}→${b}m`;
}

/**
 * Miniature 16:9 SVG framing wireframe with true Dawn sky gradient, sun disc,
 * rule-of-thirds reticle, dashed horizon sightline, camera sweep vector,
 * and shot-specific coastal architectural silhouette.
 */
export function CoastalShotWireframeSvg({ shot }: { shot: CoastalShotPreset }): JSX.Element {
  const atm = DAWN_ATMOSPHERE_META[shot.atmosphere];
  const { framing } = shot;
  const hy = Math.round(framing.horizonY01 * VIEW_H);
  const fx = Math.round(framing.focalPoint[0] * VIEW_W);
  const fy = Math.round(framing.focalPoint[1] * VIEW_H);
  const sx = Math.round(framing.sunPoint[0] * VIEW_W);
  const sy = Math.round(framing.sunPoint[1] * VIEW_H);
  const [vx1, vy1, vx2, vy2] = [
    Math.round(framing.sightline[0] * VIEW_W),
    Math.round(framing.sightline[1] * VIEW_H),
    Math.round(framing.sightline[2] * VIEW_W),
    Math.round(framing.sightline[3] * VIEW_H),
  ];

  const skyGradId = `csp-sky-${shot.id}`;
  const sunGradId = `csp-sun-${shot.id}`;
  const seaGradId = `csp-sea-${shot.id}`;
  const arrowId = `csp-arr-${shot.id}`;
  const sunRadius = shot.atmosphere === "dawn_rise" || shot.atmosphere === "synthwave_dawn" ? 8.5 : 6.5;

  const isNightLook = shot.atmosphere === "dawn_rise" || shot.atmosphere === "synthwave_dawn";
  const inkStroke = isNightLook ? "rgba(243, 237, 230, 0.78)" : "rgba(30, 25, 20, 0.74)";
  const gridStroke = isNightLook ? "rgba(243, 237, 230, 0.22)" : "rgba(30, 25, 20, 0.18)";
  const massFill = isNightLook ? "rgba(18, 24, 38, 0.62)" : "rgba(36, 71, 110, 0.22)";

  const renderSilhouette = (): JSX.Element => {
    switch (framing.guide) {
      case "horizon_low":
        // Cape headland + tiered lighthouse beacon
        return (
          <g class="csp-wf-silhouette" stroke={inkStroke} fill={massFill} strokeWidth={1.15}>
            <path d={`M122 ${hy + 4} L152 ${hy - 7} L196 ${hy - 4} L240 ${hy + 5} L240 ${VIEW_H} L112 ${VIEW_H} Z`} />
            <path d={`M160 ${hy - 6} L163 ${hy - 36} L171 ${hy - 36} L174 ${hy - 6} Z`} />
            <rect x="162" y={hy - 42} width="10" height="6" rx="1" fill="#f08a45" stroke={inkStroke} strokeWidth={0.9} />
            <line x1="167" y1={hy - 42} x2="167" y2={hy - 47} />
            <line x1="162" y1={hy - 39} x2="112" y2={hy - 49} stroke="#ffd9a3" strokeWidth={0.9} strokeDasharray="3 2" opacity={0.85} />
          </g>
        );
      case "rule_of_thirds":
        // Straight limestone seafront promenade, quay blocks & piers
        return (
          <g class="csp-wf-silhouette" stroke={inkStroke} fill={massFill} strokeWidth={1.1}>
            <path d={`M0 ${hy + 12} L240 ${hy - 4} L240 ${hy + 5} L0 ${hy + 22} Z`} />
            <rect x="28" y={hy - 12} width="26" height="22" />
            <rect x="62" y={hy - 20} width="22" height="28" />
            <rect x="92" y={hy - 14} width="32" height="20" />
            <rect x="132" y={hy - 24} width="20" height="28" />
            <rect x="160" y={hy - 11} width="28" height="14" />
            <line x1="48" y1={hy + 17} x2="48" y2={hy + 34} />
            <line x1="108" y1={hy + 13} x2="108" y2={hy + 29} />
            <line x1="176" y1={hy + 7} x2="176" y2={hy + 23} />
          </g>
        );
      case "leading_canal":
        // Parallel Grand Canal banks converging into square turning basin
        return (
          <g class="csp-wf-silhouette" stroke={inkStroke} fill={massFill} strokeWidth={1.1}>
            <polygon points={`78,${VIEW_H} 106,${hy + 14} 134,${hy + 14} 162,${VIEW_H}`} fill="rgba(36, 71, 110, 0.32)" />
            <rect x="98" y={hy + 2} width="44" height="14" fill="rgba(36, 71, 110, 0.36)" />
            <line x1="92" y1={hy + 42} x2="148" y2={hy + 42} strokeWidth={1.6} />
            <line x1="84" y1={hy + 66} x2="156" y2={hy + 66} strokeWidth={1.6} />
            <rect x="44" y={hy + 18} width="30" height="18" />
            <rect x="166" y={hy + 18} width="30" height="18" />
          </g>
        );
      case "golden_ascent":
        // Stepped Sovereign Citadel forum terraces
        return (
          <g class="csp-wf-silhouette" stroke={inkStroke} fill={massFill} strokeWidth={1.15}>
            <rect x="74" y={hy - 10} width="92" height="16" />
            <rect x="88" y={hy - 24} width="64" height="14" />
            <rect x="102" y={hy - 38} width="36" height="14" />
            <path d={`M107 ${hy - 38} Q120 ${hy - 54} 133 ${hy - 38} Z`} />
            <line x1="120" y1={hy - 47} x2="120" y2={hy - 56} />
          </g>
        );
      case "shipping_lanes":
        // Twin harbor moles, harbor mouth & offshore trade corridor curves
        return (
          <g class="csp-wf-silhouette" stroke={inkStroke} fill={massFill} strokeWidth={1.1}>
            <path d={`M0 ${hy + 8} L94 ${hy + 8} L94 ${hy + 34} L84 ${hy + 34} L84 ${hy + 14} L0 ${hy + 14} Z`} />
            <path d={`M240 ${hy + 8} L142 ${hy + 8} L142 ${hy + 34} L152 ${hy + 34} L152 ${hy + 14} L240 ${hy + 14} Z`} />
            <path d={`M26 ${hy + 52} Q118 ${hy + 34} 214 ${hy + 48}`} fill="none" stroke="#f08a45" strokeWidth={1.15} strokeDasharray="4 2.5" />
            <path d={`M118 ${hy + 6} L118 ${hy + 44}`} fill="none" stroke={inkStroke} strokeDasharray="2.5 2.5" />
          </g>
        );
      case "bridge_crossing":
        // Arched Royal Bridge span + cross-canal signal rays
        return (
          <g class="csp-wf-silhouette" stroke={inkStroke} fill={massFill} strokeWidth={1.15}>
            <path d={`M54 ${hy + 22} L186 ${hy + 22} L186 ${hy + 36} Q156 ${hy + 24} 120 ${hy + 36} Q84 ${hy + 24} 54 ${hy + 36} Z`} />
            <path d={`M62 ${hy + 18} Q120 ${hy - 6} 178 ${hy + 18}`} fill="none" stroke="#24476e" strokeWidth={1.25} />
            <circle cx="62" cy={hy + 18} r="2.5" fill="#24476e" />
            <circle cx="178" cy={hy + 18} r="2.5" fill="#24476e" />
          </g>
        );
      case "district_macro":
        // Telephoto hexagonal district parcel & house footprint
        return (
          <g class="csp-wf-silhouette" stroke={inkStroke} fill={massFill} strokeWidth={1.15}>
            <polygon points="120,44 156,60 156,94 120,110 84,94 84,60" />
            <rect x="108" y="64" width="24" height="22" />
            <rect x="92" y="74" width="12" height="12" />
            <rect x="136" y="70" width="12" height="14" />
            <circle cx={fx} cy={fy} r="22" fill="none" stroke="#24476e" strokeWidth={0.9} strokeDasharray="3 2" />
          </g>
        );
      case "forum_symmetry":
        // Monument colonnade & radial piazza axes
        return (
          <g class="csp-wf-silhouette" stroke={inkStroke} fill={massFill} strokeWidth={1.15}>
            <line x1="120" y1={hy + 4} x2="54" y2={VIEW_H} strokeDasharray="3 3" opacity={0.7} />
            <line x1="120" y1={hy + 4} x2="186" y2={VIEW_H} strokeDasharray="3 3" opacity={0.7} />
            <rect x="92" y={hy - 14} width="56" height="20" />
            <polygon points="88,51 120,34 152,51" />
            <line x1="104" y1={hy - 14} x2="104" y2={hy + 6} />
            <line x1="120" y1={hy - 14} x2="120" y2={hy + 6} />
            <line x1="136" y1={hy - 14} x2="136" y2={hy + 6} />
          </g>
        );
      case "policy_lattice":
        // Elevated city blocks linked by autonomous policy lattice arcs
        return (
          <g class="csp-wf-silhouette" stroke={inkStroke} fill={massFill} strokeWidth={1.05}>
            <rect x="40" y="76" width="22" height="18" />
            <rect x="98" y="64" width="28" height="24" />
            <rect x="162" y="72" width="24" height="20" />
            <rect x="128" y="92" width="20" height="16" />
            <path d="M51 76 Q82 42 112 64" fill="none" stroke="#f08a45" strokeWidth={1.2} />
            <path d="M112 64 Q146 44 174 72" fill="none" stroke="#7ea6cf" strokeWidth={1.2} />
            <path d="M51 86 Q96 106 138 96" fill="none" stroke="#7ea6cf" strokeWidth={1.1} />
          </g>
        );
      case "curtain_split": {
        const cx = Math.round((framing.curtainSplit01 ?? 0.52) * VIEW_W);
        return (
          <g class="csp-wf-silhouette" stroke={inkStroke} strokeWidth={1.1}>
            {/* Right half dimmed Awake plane */}
            <rect x={cx} y={0} width={VIEW_W - cx} height={VIEW_H} fill="rgba(18, 24, 38, 0.42)" stroke="none" />
            {/* Left half lit buildings, right half muted wireframe */}
            <rect x="44" y={hy - 18} width="24" height="28" fill="rgba(240, 138, 69, 0.28)" />
            <rect x="76" y={hy - 28} width="32" height="38" fill="rgba(240, 138, 69, 0.22)" />
            <rect x="136" y={hy - 22} width="28" height="32" fill="none" strokeDasharray="2 2" />
            <rect x="172" y={hy - 14} width="22" height="24" fill="none" strokeDasharray="2 2" />
            {/* 1px Curtain hairline + center handle */}
            <line x1={cx} y1={0} x2={cx} y2={VIEW_H} stroke="#f3ede6" strokeWidth={1.3} />
            <rect x={cx - 4} y={hy - 7} width="8" height="14" rx="1.5" fill="#182033" stroke="#f3ede6" strokeWidth={1} />
          </g>
        );
      }
      case "dawn_orbit":
        // High offshore orbit arc + Kiln Vermilion Act II score trajectory curve
        return (
          <g class="csp-wf-silhouette" stroke={inkStroke} fill="none" strokeWidth={1.1}>
            <ellipse cx="120" cy={hy + 22} rx="78" ry="18" stroke={inkStroke} strokeDasharray="3 2.5" opacity={0.75} />
            <path d={`M54 ${hy + 20} L106 ${hy + 4} L152 ${hy + 12} L188 ${hy + 24}`} fill={massFill} />
            {/* Kiln Vermilion Act II trajectory curve */}
            <path d={`M36 ${hy + 32} C78 ${hy + 28}, 126 ${hy + 10}, 198 ${hy - 26}`} stroke="#d47652" strokeWidth={1.6} />
            <circle cx="198" cy={hy - 26} r="2.6" fill="#d47652" stroke="none" />
          </g>
        );
      case "street_avenue":
        // Low-altitude eye-level travertine avenue & market colonnade receding toward skyline
        return (
          <g class="csp-wf-silhouette" stroke={inkStroke} fill={massFill} strokeWidth={1.1}>
            <polygon points={`22,${VIEW_H} 102,${hy + 4} 138,${hy + 4} 218,${VIEW_H}`} fill="none" strokeDasharray="3 2.5" opacity={0.8} />
            {/* Left & right market colonnade bays */}
            <rect x="18" y={hy - 28} width="26" height="58" />
            <rect x="50" y={hy - 18} width="20" height="40" />
            <rect x="76" y={hy - 10} width="14" height="24" />
            <rect x="196" y={hy - 28} width="26" height="58" />
            <rect x="170" y={hy - 18} width="20" height="40" />
            <rect x="150" y={hy - 10} width="14" height="24" />
            {/* Civic skyline & dome silhouette at vanishing point */}
            <rect x="104" y={hy - 14} width="32" height="18" />
            <path d={`M111 ${hy - 14} Q120 ${hy - 26} 129 ${hy - 14} Z`} />
          </g>
        );
      case "forum_eye_level":
        // Low-altitude eye-level Roman forum plaza, porticos & Capitolium podium steps
        return (
          <g class="csp-wf-silhouette" stroke={inkStroke} fill={massFill} strokeWidth={1.1}>
            {/* Plaza paving lines */}
            <line x1="16" y1={VIEW_H} x2="86" y2={hy + 8} strokeDasharray="3 2.5" opacity={0.65} />
            <line x1="224" y1={VIEW_H} x2="154" y2={hy + 8} strokeDasharray="3 2.5" opacity={0.65} />
            {/* Flanking porticos */}
            <rect x="16" y={hy - 16} width="46" height="32" />
            <rect x="178" y={hy - 16} width="46" height="32" />
            {/* Capitolium podium steps + hexastyle pediment */}
            <rect x="78" y={hy + 2} width="84" height="10" />
            <rect x="86" y={hy - 6} width="68" height="8" />
            <rect x="92" y={hy - 28} width="56" height="22" />
            <polygon points={`88,${hy - 28} 120,${hy - 44} 152,${hy - 28}`} />
            <line x1="102" y1={hy - 28} x2="102" y2={hy - 6} />
            <line x1="114" y1={hy - 28} x2="114" y2={hy - 6} />
            <line x1="126" y1={hy - 28} x2="126" y2={hy - 6} />
            <line x1="138" y1={hy - 28} x2="138" y2={hy - 6} />
          </g>
        );
      case "archipelago_wide":
      default:
        // Wide coastal plain, shoreline contour, canal & distant ridge
        return (
          <g class="csp-wf-silhouette" stroke={inkStroke} fill={massFill} strokeWidth={1.05}>
            <path d={`M0 ${hy} Q48 ${hy - 12} 96 ${hy - 4} Q146 ${hy - 10} 198 ${hy - 2} L240 ${hy}`} fill="none" opacity={0.6} />
            <path d={`M0 ${hy + 20} L156 ${hy + 20} Q184 ${hy + 20} 192 ${hy + 34} L192 ${hy + 50} L0 ${hy + 50} Z`} />
            <line x1="94" y1={hy + 8} x2="94" y2={hy + 50} stroke="#24476e" strokeWidth={3.2} />
            <circle cx="124" cy={hy + 30} r="6" />
          </g>
        );
    }
  };

  return (
    <svg
      class="csp-wireframe-svg"
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      width={VIEW_W}
      height={VIEW_H}
      role="img"
      aria-label={`${shot.title} framing wireframe: ${shot.atmosphereLabel} sky, ${formatCoastalAnchorLabel(shot.anchor)} anchor, rule-of-thirds grid and horizon sightline at ${Math.round(framing.horizonY01 * 100)}%`}
    >
      <defs>
        <linearGradient id={skyGradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={atm.zenithHex} />
          <stop offset="100%" stopColor={atm.horizonHex} />
        </linearGradient>
        <linearGradient id={sunGradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={atm.discTopHex} />
          <stop offset="100%" stopColor={atm.discBottomHex} />
        </linearGradient>
        <linearGradient id={seaGradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={atm.horizonHex} stopOpacity={0.38} />
          <stop offset="100%" stopColor={isNightLook ? "#121826" : "#24476e"} stopOpacity={0.55} />
        </linearGradient>
        <marker
          id={arrowId}
          viewBox="0 0 8 8"
          refX="6"
          refY="4"
          markerWidth="5.5"
          markerHeight="5.5"
          orient="auto-start-reverse"
        >
          <path d="M1 1.2 L6.8 4 L1 6.8 Z" fill="#f08a45" />
        </marker>
      </defs>

      {/* Sky dome */}
      <rect x="0" y="0" width={VIEW_W} height={hy} fill={`url(#${skyGradId})`} />
      {/* Coastal sea / plain below horizon */}
      <rect x="0" y={hy} width={VIEW_W} height={VIEW_H - hy} fill={`url(#${seaGradId})`} />

      {/* Sun disc + analytic corona (the sole luminous element on screen) */}
      <circle cx={sx} cy={sy} r={sunRadius * 2.1} fill={atm.discTopHex} opacity={0.18} />
      <circle cx={sx} cy={sy} r={sunRadius} fill={`url(#${sunGradId})`} />

      {/* Shot-specific coastal architectural silhouette */}
      {renderSilhouette()}

      {/* Rule-of-thirds framing grid */}
      <g class="csp-wf-thirds" stroke={gridStroke} strokeWidth={0.75} data-wireframe-thirds="true">
        <line x1={80} y1={0} x2={80} y2={VIEW_H} />
        <line x1={160} y1={0} x2={160} y2={VIEW_H} />
        <line x1={0} y1={45} x2={VIEW_W} y2={45} />
        <line x1={0} y1={90} x2={VIEW_W} y2={90} />
      </g>

      {/* Horizon sightline indicator */}
      <line
        class="csp-wf-horizon"
        data-wireframe-horizon="true"
        x1={0}
        y1={hy}
        x2={VIEW_W}
        y2={hy}
        stroke={inkStroke}
        strokeWidth={0.9}
        strokeDasharray="3.5 3"
        opacity={0.75}
      />

      {/* Camera sweep sightline & focal crosshair */}
      <line
        class="csp-wf-sightline"
        data-wireframe-sightline="true"
        x1={vx1}
        y1={vy1}
        x2={vx2}
        y2={vy2}
        stroke="#f08a45"
        strokeWidth={1.35}
        markerEnd={`url(#${arrowId})`}
      />
      <circle cx={fx} cy={fy} r={4.2} fill="none" stroke="#f08a45" strokeWidth={1.2} />
      <circle cx={fx} cy={fy} r={1.3} fill="#f08a45" />

      {/* Optical viewfinder corner registration brackets */}
      <g stroke={inkStroke} strokeWidth={1.1} fill="none" opacity={0.65}>
        <path d="M8 16 L8 8 L16 8" />
        <path d="M224 8 L232 8 L232 16" />
        <path d="M8 119 L8 127 L16 127" />
        <path d="M224 127 L232 127 L232 119" />
      </g>
    </svg>
  );
}

export function CoastalShotPicker({
  activeShotId = null,
  nSeats = 20,
  maxBuiltRadius = 38,
  seed = 1337,
  worldPlan,
  runId = "astra-castle-n20-02",
  focusSeat,
  exportPreset = "4k",
  theme,
  onApplyShot,
  onExportStoryboard,
  onClose,
}: CoastalShotPickerProps): JSX.Element {
  const [category, setCategory] = useState<CoastalShotFilterCategory>("all");
  const [atmosphereFilter, setAtmosphereFilter] = useState<"all" | AtmosphereId>("all");
  const [selectedId, setSelectedId] = useState<string>(
    activeShotId ?? COASTAL_SHOT_LIBRARY[0]!.id,
  );
  const [exportedShotId, setExportedShotId] = useState<string | null>(null);

  useEffect(() => {
    if (activeShotId) setSelectedId(activeShotId);
  }, [activeShotId]);

  useEffect(() => {
    if (!onClose || typeof window === "undefined") return;
    const win = window;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    win.addEventListener("keydown", onKeyDown);
    return () => {
      win.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  const plan = useMemo(
    () => worldPlan ?? coastalPlan(Math.max(1, Math.round(nSeats)), maxBuiltRadius, seed),
    [worldPlan, nSeats, maxBuiltRadius, seed],
  );

  const visibleShots = useMemo(
    () => filterCoastalShots(category, atmosphereFilter),
    [category, atmosphereFilter],
  );

  const resolvedById = useMemo(() => {
    const map = new Map<string, ResolvedCoastalShotCamera>();
    for (const shot of COASTAL_SHOT_LIBRARY) {
      map.set(
        shot.id,
        resolveCoastalShotCamera(shot, {
          plan,
          seatOverride: focusSeat,
        }),
      );
    }
    return map;
  }, [plan, focusSeat]);

  // Keep strictly ONE active visible shot so at most ONE Dawn Orange primary CTA appears on screen
  const activeVisibleShot =
    visibleShots.find((s) => s.id === selectedId) ?? visibleShots[0] ?? null;

  const activeResolved = activeVisibleShot
    ? resolvedById.get(activeVisibleShot.id) ?? null
    : null;

  const categoryCounts = useMemo(() => {
    const counts: Record<CoastalShotFilterCategory, number> = {
      all: filterCoastalShots("all", atmosphereFilter).length,
      waterfront: filterCoastalShots("waterfront", atmosphereFilter).length,
      civic: filterCoastalShots("civic", atmosphereFilter).length,
      telemetry: filterCoastalShots("telemetry", atmosphereFilter).length,
      act2: filterCoastalShots("act2", atmosphereFilter).length,
    };
    return counts;
  }, [atmosphereFilter]);

  const handleApply = (shot: CoastalShotPreset) => {
    setSelectedId(shot.id);
    const resolved =
      resolvedById.get(shot.id) ??
      resolveCoastalShotCamera(shot, { plan, seatOverride: focusSeat });
    onApplyShot(shot, resolved);
  };

  const handleExport = (shot: CoastalShotPreset) => {
    setSelectedId(shot.id);
    const sb = exportCoastalShotStoryboard(shot, {
      plan,
      runId,
      preset: exportPreset,
      seatOverride: focusSeat,
    });
    const json = serializeCoastalStoryboardJson(sb);
    const filename = formatCoastalShotFilename(shot, runId);
    setExportedShotId(shot.id);
    onExportStoryboard(sb, json, shot, filename);
  };

  return (
    <section
      class="csp-panel"
      aria-label="Coastal shot library"
      data-testid="coastal-shot-picker"
      {...(theme ? { "data-theme": theme } : {})}
    >
      <header class="csp-header">
        <div class="csp-title-block">
          <h2 class="csp-title">Coastal shot library</h2>
          <p class="csp-subtitle">
            {COASTAL_SHOT_LIBRARY.length} director-grade &amp; human-scale camera setups anchored to coastalPlan(N) and ready for offline 4K capture
          </p>
        </div>
        <div class="csp-header-right">
          <div class="csp-plan-stamp" data-testid="csp-plan-stamp">
            <span>N={plan.nSeats}</span>
            <span aria-hidden="true">·</span>
            <span>R={Math.round(plan.R)}m</span>
            <span aria-hidden="true">·</span>
            <span>{COASTAL_SHOT_LIBRARY.length} shots</span>
          </div>
          {onClose && (
            <button
              type="button"
              class="csp-close-btn"
              onClick={onClose}
              aria-label="Close coastal shot library"
              title="Close (Esc)"
              data-testid="csp-close-btn"
            >
              ×
            </button>
          )}
        </div>
      </header>

      <div class="csp-toolbar">
        <div class="csp-tabs" role="tablist" aria-label="Shot category">
          {COASTAL_SHOT_CATEGORIES.map((cat) => {
            const active = category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={active}
                class={`csp-tab${active ? " is-active" : ""}`}
                data-testid={`csp-cat-${cat.id}`}
                onClick={() => setCategory(cat.id)}
              >
                <span>{cat.label}</span>
                <span class="csp-tab-count">{categoryCounts[cat.id]}</span>
              </button>
            );
          })}
        </div>

        <div class="csp-atm-filter" role="group" aria-label="Filter by Dawn atmosphere">
          <button
            type="button"
            class={`csp-atm-chip${atmosphereFilter === "all" ? " is-active" : ""}`}
            aria-pressed={atmosphereFilter === "all"}
            data-testid="csp-atm-all"
            onClick={() => setAtmosphereFilter("all")}
          >
            All light
          </button>
          {ATMOSPHERE_IDS.map((atmId) => {
            const meta = DAWN_ATMOSPHERE_META[atmId];
            const active = atmosphereFilter === atmId;
            return (
              <button
                key={atmId}
                type="button"
                class={`csp-atm-chip${active ? " is-active" : ""}`}
                aria-pressed={active}
                title={meta.label}
                aria-label={`Filter by ${meta.label}`}
                data-testid={`csp-atm-${atmId}`}
                onClick={() => setAtmosphereFilter(active ? "all" : atmId)}
              >
                <span
                  class="csp-atm-swatch"
                  aria-hidden="true"
                  style={{
                    backgroundImage: `linear-gradient(180deg, ${meta.zenithHex} 0%, ${meta.horizonHex} 100%)`,
                  }}
                />
                <span class="csp-atm-name">{meta.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {visibleShots.length === 0 ? (
        <div class="csp-empty" data-testid="csp-empty">
          <p class="csp-empty-title">No coastal presets match this filter</p>
          <button
            type="button"
            class="csp-btn csp-btn--secondary"
            onClick={() => {
              setCategory("all");
              setAtmosphereFilter("all");
            }}
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div class="csp-grid" data-testid="csp-shot-grid">
          {visibleShots.map((shot) => {
            const resolved = resolvedById.get(shot.id)!;
            const isSelected = activeVisibleShot?.id === shot.id;
            const isExported = exportedShotId === shot.id;
            const atm = DAWN_ATMOSPHERE_META[shot.atmosphere];

            return (
              <article
                key={shot.id}
                class={`csp-card${isSelected ? " is-selected" : ""}${shot.act === 2 ? " is-act2" : ""}`}
                data-testid={`csp-card-${shot.id}`}
                data-shot-id={shot.id}
                data-atmosphere={shot.atmosphere}
                data-selected={isSelected ? "true" : "false"}
              >
                <button
                  type="button"
                  class="csp-wireframe-btn"
                  aria-label={`Select ${shot.title}`}
                  onClick={() => setSelectedId(shot.id)}
                >
                  <CoastalShotWireframeSvg shot={shot} />
                  <span class="csp-wf-overlay-tl">
                    {String(shot.index).padStart(2, "0")} · {shot.framing.aspectLabel}
                  </span>
                  <span class="csp-wf-overlay-br">
                    <span
                      class="csp-wf-sky-dot"
                      aria-hidden="true"
                      style={{
                        backgroundImage: `linear-gradient(180deg, ${atm.discTopHex} 0%, ${atm.discBottomHex} 100%)`,
                      }}
                    />
                    {shot.atmosphereLabel}
                  </span>
                </button>

                <div class="csp-card-body">
                  <div class="csp-card-head">
                    <h3 class="csp-card-title">{shot.title}</h3>
                    <span class={`csp-lens-tag${shot.act === 2 ? " is-act2" : ""}`}>
                      {shot.lensLabel}
                    </span>
                  </div>

                  <p class="csp-card-desc">{shot.subtitle}</p>

                  <dl class="csp-specs" aria-label={`${shot.title} camera specs`}>
                    <div class="csp-spec-item">
                      <dt>Anchor</dt>
                      <dd>{formatCoastalAnchorLabel(resolved.anchor)}</dd>
                    </div>
                    <div class="csp-spec-item">
                      <dt>FOV</dt>
                      <dd>{formatFov(shot.fovDeg)}</dd>
                    </div>
                    <div class="csp-spec-item">
                      <dt>Range</dt>
                      <dd>{formatDistRange(resolved.distanceRange)}</dd>
                    </div>
                    <div class="csp-spec-item">
                      <dt>Timing</dt>
                      <dd>
                        {formatDaySpan(shot.day)} · {shot.durationSec}s · {shot.ease}
                      </dd>
                    </div>
                  </dl>

                  {shot.act2Notice && (
                    <p class="csp-act2-notice" data-testid={`csp-act2-notice-${shot.id}`}>
                      Act II · {shot.act2Notice}
                    </p>
                  )}

                  <div class="csp-card-actions">
                    <button
                      type="button"
                      class={`csp-btn ${isSelected ? "csp-btn--primary" : "csp-btn--secondary"}`}
                      data-testid={`csp-apply-${shot.id}`}
                      data-primary-cta={isSelected ? "true" : "false"}
                      aria-pressed={isSelected}
                      onClick={() => handleApply(shot)}
                    >
                      Apply camera
                    </button>
                    <button
                      type="button"
                      class="csp-btn csp-btn--outline"
                      data-testid={`csp-export-${shot.id}`}
                      onClick={() => handleExport(shot)}
                    >
                      {isExported ? "Exported JSON" : "Export Storyboard JSON"}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {activeVisibleShot && activeResolved && (
        <footer class="csp-footer" data-testid="csp-active-telemetry">
          <div class="csp-footer-meta">
            <span class="csp-footer-label">Selected shot</span>
            <span class="csp-footer-val">
              {activeVisibleShot.title} · target ({activeResolved.targetPos[0]}, {activeResolved.targetPos[1]}, {activeResolved.targetPos[2]}) · {activeVisibleShot.ease}
            </span>
          </div>
          <code class="csp-cli-preview" data-testid="csp-cli-preview">
            {buildCinemaRenderCommandForShot(activeVisibleShot, {
              runId,
              preset: exportPreset,
            })}
          </code>
        </footer>
      )}
    </section>
  );
}
