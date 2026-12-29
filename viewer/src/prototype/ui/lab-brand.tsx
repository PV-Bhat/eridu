/**
 * Project ERiDU — Frontier AI Lab Iconography & Theme-Aware Chart Palette
 *
 * Keeps `brand.ts` strictly untouched (protected file) while providing:
 *   1. Crisp, theme-aware inline SVG icons for every frontier AI lab (works on both
 *      Archival Parchment light ground and Nocturnal Folio dark ground — zero invisible white SVGs!).
 *   2. High-contrast publication color schemes per lab & model (CIE perceptual separation +
 *      >= 4.5:1 legibility on parchment #faf6ee and dark #1f1b17).
 *   3. Embeddable `<SvgLabGlyph>` helper for placing crisp lab marks directly inside SVG charts.
 */

import type { ModelLabId, ModelMarkerShape } from "../brand";

export interface LabVisualIdentity {
  id: ModelLabId;
  name: string;
  shortName: string;
  /** Primary lab color on light Archival Parchment ground (#faf6ee). */
  lightHex: string;
  /** Soft wash tint for badges/highlights on light Parchment. */
  lightTint: string;
  /** Primary lab color on dark Nocturnal Folio ground (#1f1b17). */
  darkHex: string;
  /** Soft wash tint for badges/highlights on dark Nocturnal Folio. */
  darkTint: string;
  /** Ordering weight in frontier-lab legends & filters. */
  order: number;
}

export const LAB_IDENTITIES: Readonly<Record<ModelLabId, LabVisualIdentity>> = {
  openai: {
    id: "openai",
    name: "OpenAI",
    shortName: "OpenAI",
    lightHex: "#0b7a5c",
    lightTint: "rgba(11, 122, 92, 0.11)",
    darkHex: "#10b981",
    darkTint: "rgba(16, 185, 129, 0.16)",
    order: 1,
  },
  google: {
    id: "google",
    name: "Google DeepMind",
    shortName: "DeepMind",
    lightHex: "#1d5fa7",
    lightTint: "rgba(29, 95, 167, 0.11)",
    darkHex: "#54a9ff",
    darkTint: "rgba(84, 169, 255, 0.16)",
    order: 2,
  },
  anthropic: {
    id: "anthropic",
    name: "Anthropic",
    shortName: "Anthropic",
    lightHex: "#c25027",
    lightTint: "rgba(194, 80, 39, 0.11)",
    darkHex: "#eb8057",
    darkTint: "rgba(235, 128, 87, 0.16)",
    order: 3,
  },
  thinkingmachines: {
    id: "thinkingmachines",
    name: "Thinking Machines",
    shortName: "Thinking Machines",
    lightHex: "#5c4d7d",
    lightTint: "rgba(92, 77, 125, 0.11)",
    darkHex: "#c4b5fd",
    darkTint: "rgba(196, 181, 253, 0.16)",
    order: 4,
  },
  xai: {
    id: "xai",
    name: "xAI",
    shortName: "xAI",
    lightHex: "#334155",
    lightTint: "rgba(51, 65, 85, 0.10)",
    darkHex: "#e2e8f0",
    darkTint: "rgba(226, 232, 240, 0.15)",
    order: 5,
  },
  deepseek: {
    id: "deepseek",
    name: "DeepSeek",
    shortName: "DeepSeek",
    lightHex: "#0369a1",
    lightTint: "rgba(3, 105, 161, 0.10)",
    darkHex: "#38bdf8",
    darkTint: "rgba(56, 189, 248, 0.15)",
    order: 6,
  },
  meta: {
    id: "meta",
    name: "Meta",
    shortName: "Meta",
    lightHex: "#1d4ed8",
    lightTint: "rgba(29, 78, 216, 0.10)",
    darkHex: "#60a5fa",
    darkTint: "rgba(96, 165, 250, 0.15)",
    order: 7,
  },
  mistral: {
    id: "mistral",
    name: "Mistral AI",
    shortName: "Mistral",
    lightHex: "#c2410c",
    lightTint: "rgba(194, 65, 12, 0.10)",
    darkHex: "#fb923c",
    darkTint: "rgba(251, 146, 60, 0.15)",
    order: 8,
  },
  qwen: {
    id: "qwen",
    name: "Alibaba Qwen",
    shortName: "Qwen",
    lightHex: "#6d28d9",
    lightTint: "rgba(109, 40, 217, 0.10)",
    darkHex: "#a78bfa",
    darkTint: "rgba(167, 139, 250, 0.15)",
    order: 9,
  },
  synthetic: {
    id: "synthetic",
    name: "Benchmark Control",
    shortName: "Control",
    lightHex: "#786c5c",
    lightTint: "rgba(120, 108, 92, 0.11)",
    darkHex: "#a89c8a",
    darkTint: "rgba(168, 156, 138, 0.15)",
    order: 99,
  },
  unknown: {
    id: "unknown",
    name: "Eridu Lab",
    shortName: "Other",
    lightHex: "#6b635b",
    lightTint: "rgba(107, 99, 91, 0.10)",
    darkHex: "#a8a29e",
    darkTint: "rgba(168, 162, 158, 0.14)",
    order: 100,
  },
};

export interface ModelChartStyle {
  labId: ModelLabId;
  color: string;
  labColor: string;
  labTint: string;
  shape: ModelMarkerShape;
  dash: string;
  strokeWidth: number;
}

/**
 * Distinct per-model chart colors harmonized inside each frontier lab's chromatic family,
 * calibrated separately for Archival Parchment (light) and Nocturnal Folio (dark).
 */
export function resolveModelChartStyle(
  modelName: string,
  labId: ModelLabId,
  isDark: boolean,
  fallbackShape: ModelMarkerShape = "circle",
  fallbackDash = "",
): ModelChartStyle {
  const lab = LAB_IDENTITIES[labId] ?? LAB_IDENTITIES.unknown;
  const labColor = isDark ? lab.darkHex : lab.lightHex;
  const labTint = isDark ? lab.darkTint : lab.lightTint;
  const m = modelName.toLowerCase();

  // OpenAI family — Emerald / Deep Teal / Pine
  if (m.includes("astra")) {
    return { labId: "openai", color: isDark ? "#10b981" : "#047857", labColor, labTint, shape: "circle", dash: "", strokeWidth: 2.4 };
  }
  if (m.includes("sol")) {
    return { labId: "openai", color: isDark ? "#2dd4bf" : "#0f766e", labColor, labTint, shape: "triangle", dash: "6 3", strokeWidth: 2.2 };
  }
  if (m.includes("terra")) {
    return { labId: "openai", color: isDark ? "#4ade80" : "#3f7d20", labColor, labTint, shape: "square", dash: "2.5 2.5", strokeWidth: 2.0 };
  }

  // Google DeepMind family — Cobalt / Royal Indigo
  if (m.includes("neon")) {
    return { labId: "google", color: isDark ? "#38bdf8" : "#0369a1", labColor, labTint, shape: "circle", dash: "", strokeWidth: 2.3 };
  }
  if (m.includes("hydrogen")) {
    return { labId: "google", color: isDark ? "#818cf8" : "#4338ca", labColor, labTint, shape: "diamond", dash: "6 3", strokeWidth: 2.1 };
  }

  // Anthropic family — Ochre Amber / Terracotta Vermilion
  if (m.includes("fable")) {
    return { labId: "anthropic", color: isDark ? "#f59e0b" : "#b45309", labColor, labTint, shape: "triangle", dash: "", strokeWidth: 2.3 };
  }
  if (m.includes("opus")) {
    return { labId: "anthropic", color: isDark ? "#fb7185" : "#be3a34", labColor, labTint, shape: "square", dash: "5 3", strokeWidth: 2.2 };
  }

  // Thinking Machines Lab family — Imperial Plum / Slate Graphite
  if (m.includes("small") || m.includes("2s")) {
    return { labId: "thinkingmachines", color: isDark ? "#ddd6fe" : "#5b4780", labColor, labTint, shape: "circle", dash: "", strokeWidth: 2.1 };
  }
  if (m.includes("mini") || m.includes("2m")) {
    return { labId: "thinkingmachines", color: isDark ? "#a78bfa" : "#7c6d99", labColor, labTint, shape: "diamond", dash: "4 3", strokeWidth: 2.0 };
  }

  return {
    labId,
    color: labColor,
    labColor,
    labTint,
    shape: fallbackShape,
    dash: fallbackDash,
    strokeWidth: 2.1,
  };
}

const OPENAI_PATH =
  "M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z";

const CLAUDE_PATH =
  "M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z";

const GEMINI_PATH =
  "M20.616 10.835a14.147 14.147 0 01-4.45-3.001 14.111 14.111 0 01-3.678-6.452.503.503 0 00-.975 0 14.134 14.134 0 01-3.679 6.452 14.155 14.155 0 01-4.45 3.001c-.65.28-1.318.505-2.002.678a.502.502 0 000 .975c.684.172 1.35.397 2.002.677a14.147 14.147 0 014.45 3.001 14.112 14.112 0 013.679 6.453.502.502 0 00.975 0c.172-.685.397-1.351.677-2.003a14.145 14.145 0 013.001-4.45 14.113 14.113 0 016.453-3.678.503.503 0 000-.975 13.245 13.245 0 01-2.003-.678z";

function LabPaths({ labId, color }: { labId: ModelLabId; color: string }) {
  if (labId === "openai") {
    return <path d={OPENAI_PATH} fill={color} fill-rule="evenodd" />;
  }
  if (labId === "anthropic") {
    return <path d={CLAUDE_PATH} fill={color} />;
  }
  if (labId === "google") {
    return <path d={GEMINI_PATH} fill={color} />;
  }
  if (labId === "thinkingmachines") {
    return (
      <>
        <rect x="3" y="3" width="18" height="18" rx="3" fill="none" stroke={color} stroke-width="2.4" />
        <rect x="8.2" y="8.2" width="7.6" height="7.6" rx="1.2" fill={color} fill-opacity="0.35" stroke={color} stroke-width="1.3" />
      </>
    );
  }
  if (labId === "xai") {
    return <path d="M4 4l16 16M20 4L4 20" stroke={color} stroke-width="2.6" stroke-linecap="round" />;
  }
  if (labId === "synthetic") {
    return (
      <>
        <polygon points="12,2.5 21.5,12 12,21.5 2.5,12" fill="none" stroke={color} stroke-width="2.2" />
        <circle cx="12" cy="12" r="3" fill={color} />
      </>
    );
  }
  return <circle cx="12" cy="12" r="7.5" fill="none" stroke={color} stroke-width="2.4" />;
}

/** Crisp standalone inline SVG icon for any frontier AI lab (HTML contexts: pills, headers, legends, cards). */
export function LabIcon({
  labId,
  size = 14,
  isDark = false,
  color,
  className,
}: {
  labId: ModelLabId;
  size?: number;
  isDark?: boolean;
  color?: string;
  className?: string;
}) {
  const lab = LAB_IDENTITIES[labId] ?? LAB_IDENTITIES.unknown;
  const fill = color ?? (isDark ? lab.darkHex : lab.lightHex);
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      class={className}
      style="flex:none;display:inline-block;vertical-align:middle"
      aria-hidden="true"
    >
      <LabPaths labId={labId} color={fill} />
    </svg>
  );
}

/** Embeddable SVG `<g>` icon positioned at `(x, y)` inside research chart SVGs (direct curve labels & legends). */
export function SvgLabGlyph({
  labId,
  x,
  y,
  size = 10,
  color,
  isDark = false,
}: {
  labId: ModelLabId;
  x: number;
  y: number;
  size?: number;
  color?: string;
  isDark?: boolean;
}) {
  const lab = LAB_IDENTITIES[labId] ?? LAB_IDENTITIES.unknown;
  const fill = color ?? (isDark ? lab.darkHex : lab.lightHex);
  const scale = size / 24;
  return (
    <g transform={`translate(${(x - size / 2).toFixed(1)},${(y - size / 2).toFixed(1)}) scale(${scale.toFixed(4)})`}>
      <LabPaths labId={labId} color={fill} />
    </g>
  );
}
