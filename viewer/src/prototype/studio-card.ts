/**
 * Project ERiDU — Broadcast-Grade Studio Card PNG Composer & Share Summary Formatter (UI-1).
 *
 * Composites a captured 3D WebGL frame with a museum-grade Classic ERiDU lower-third
 * metadata bar (ERiDU sunburst emblem + wordmark, Model & Lab lockup, Act I / Act II
 * era badge, Day / Machine Day, live Score, and Act II ×D100 multiplier + 0 LLM Calls)
 * and formats ready-to-paste X / YouTube / educator / researcher share blurbs.
 */

export interface StudioCardMeta {
  modelName: string;
  labName?: string | null;
  labColor?: string | null;
  runName: string;
  agents?: number | null;
  day: number;
  totalDays: number;
  isAct2: boolean;
  scoreText: string;
  multText?: string | null;
  dailyGainText?: string | null;
  llmCallsText?: string | null;
  viewLabel?: string | null;
  splitCompare?: boolean;
  permalink: string;
  emblemUrl: string;
}

/** Build a crisp, ready-to-paste X / YouTube / educator / frontier-lab share blurb. */
export function formatShareSummary(meta: StudioCardMeta): string {
  const details: string[] = [];
  if (meta.labName && meta.labName.toLowerCase() !== meta.modelName.toLowerCase()) {
    details.push(meta.labName);
  }
  if (meta.agents != null && meta.agents > 0) {
    details.push(`N=${meta.agents}`);
  }
  const identity = details.length ? `${meta.modelName} (${details.join(" · ")})` : meta.modelName;
  const dayPart = meta.isAct2
    ? `Machine Day ${meta.day}/${meta.totalDays}`
    : `Day ${meta.day}/${meta.totalDays}`;
  const metrics: string[] = [];
  if (meta.scoreText && meta.scoreText !== "—") metrics.push(`Score ${meta.scoreText}`);
  if (meta.isAct2) {
    const act2Notes: string[] = [];
    if (meta.multText && meta.multText !== "—") act2Notes.push(`${meta.multText} vs D100`);
    if (meta.llmCallsText) act2Notes.push(meta.llmCallsText);
    if (act2Notes.length) metrics.push(act2Notes.join(" · "));
  }
  const metricStr = metrics.length ? ` · ${metrics.join(" · ")}` : "";
  const lensTag = meta.splitCompare
    ? ` [Split Compare · ${meta.viewLabel ?? "Analysis"}]`
    : meta.viewLabel && meta.viewLabel !== "City"
      ? ` [${meta.viewLabel}]`
      : "";
  return `Project ERiDU · ${identity} — ${dayPart}${metricStr}${lensTag}\nExplore live in 3D: ${meta.permalink}`;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let s = text;
  while (s.length > 2 && ctx.measureText(`${s}…`).width > maxW) {
    s = s.slice(0, -1);
  }
  return `${s}…`;
}

/**
 * Composite a live WebGL frame with a refined Classic ERiDU broadcast lower-third bar.
 * Falls back cleanly to `rawCanvasDataUrl` if Canvas 2D is unavailable.
 */
export async function composeStudioCardPng(
  rawCanvasDataUrl: string,
  meta: StudioCardMeta,
): Promise<string> {
  try {
    const [sceneImg, emblemImg] = await Promise.all([
      loadImage(rawCanvasDataUrl),
      meta.emblemUrl ? loadImage(meta.emblemUrl) : Promise.resolve(null),
    ]);
    if (!sceneImg) return rawCanvasDataUrl;

    const w = sceneImg.naturalWidth || sceneImg.width;
    const h = sceneImg.naturalHeight || sceneImg.height;
    if (!w || !h) return rawCanvasDataUrl;

    const out = document.createElement("canvas");
    out.width = w;
    out.height = h;
    const ctx = out.getContext("2d");
    if (!ctx) return rawCanvasDataUrl;

    // 1. Base 3D render
    ctx.drawImage(sceneImg, 0, 0, w, h);

    // 2. Subtle bottom vignette for effortless legibility
    const barH = Math.max(66, Math.min(116, Math.round(h * 0.102)));
    const padOuter = Math.max(14, Math.round(w * 0.015));
    const vigH = barH + padOuter * 2.2;
    const vig = ctx.createLinearGradient(0, h - vigH, 0, h);
    vig.addColorStop(0, "rgba(12, 8, 6, 0)");
    vig.addColorStop(1, "rgba(12, 8, 6, 0.54)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, h - vigH, w, vigH);

    // 3. Obsidian-Basalt × Warm Gold Liquid Glass Lower-Third Card
    const cardX = padOuter;
    const cardY = h - barH - padOuter;
    const cardW = w - padOuter * 2;
    const radius = Math.max(12, Math.round(barH * 0.2));
    const labHex = meta.labColor || "#d9a24b";

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, barH, radius);
    const cardGrad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + barH);
    cardGrad.addColorStop(0, "rgba(22, 16, 12, 0.92)");
    cardGrad.addColorStop(0.55, "rgba(28, 21, 16, 0.89)");
    cardGrad.addColorStop(1, "rgba(20, 15, 11, 0.93)");
    ctx.fillStyle = cardGrad;
    ctx.fill();

    // Subtle specular top highlight + warm gold perimeter
    ctx.strokeStyle = "rgba(229, 183, 98, 0.42)";
    ctx.lineWidth = Math.max(1.2, h * 0.0016);
    ctx.stroke();

    // Left vertical lab accent stripe inside clipped card
    ctx.clip();
    const stripeW = Math.max(4, Math.round(barH * 0.065));
    const stripeGrad = ctx.createLinearGradient(cardX, cardY, cardX, cardY + barH);
    stripeGrad.addColorStop(0, "#f6d58f");
    stripeGrad.addColorStop(0.45, labHex);
    stripeGrad.addColorStop(1, "#c85a32");
    ctx.fillStyle = stripeGrad;
    ctx.fillRect(cardX, cardY, stripeW, barH);
    ctx.restore();

    const fontSans = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    const innerPadX = Math.max(16, Math.round(barH * 0.24));
    const midY = cardY + barH * 0.5;

    // 4. Left Lockup: ERiDU Sunburst Emblem + ERiDU Wordmark
    const iconSize = Math.round(barH * 0.56);
    const iconX = cardX + stripeW + innerPadX;
    const iconY = Math.round(midY - iconSize * 0.5);

    if (emblemImg) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(iconX, iconY, iconSize, iconSize, Math.round(iconSize * 0.22));
      ctx.clip();
      ctx.drawImage(emblemImg, iconX, iconY, iconSize, iconSize);
      ctx.restore();
    } else {
      ctx.fillStyle = "#c85a32";
      ctx.beginPath();
      ctx.roundRect(iconX, iconY, iconSize, iconSize, Math.round(iconSize * 0.22));
      ctx.fill();
      ctx.fillStyle = "#f6d58f";
      ctx.beginPath();
      ctx.arc(iconX + iconSize * 0.5, iconY + iconSize * 0.5, iconSize * 0.28, 0, Math.PI * 2);
      ctx.fill();
    }

    const brandX = iconX + iconSize + Math.round(barH * 0.18);
    const brandFs = Math.max(15, Math.round(barH * 0.26));
    const subFs = Math.max(9.5, Math.round(barH * 0.135));
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillStyle = "#f7e2b2";
    ctx.font = `800 ${brandFs}px ${fontSans}`;
    ctx.fillText("ERiDU", brandX, midY - barH * 0.13);
    ctx.fillStyle = "#bdaea0";
    ctx.font = `700 ${subFs}px ${fontSans}`;
    ctx.fillText("MULTI-AGENT OBSERVATORY", brandX, midY + barH * 0.18);

    const brandColEnd = brandX + Math.max(ctx.measureText("MULTI-AGENT OBSERVATORY").width, Math.round(barH * 2.15));

    // Vertical hairline separator
    const sep1X = brandColEnd + Math.round(barH * 0.22);
    ctx.strokeStyle = "rgba(226, 186, 144, 0.22)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sep1X, cardY + barH * 0.2);
    ctx.lineTo(sep1X, cardY + barH * 0.8);
    ctx.stroke();

    // 5. Right Telemetry Cells (measured first so center model title never collides!)
    const rightEdge = cardX + cardW - innerPadX;
    const metricValFs = Math.max(15, Math.round(barH * 0.26));
    const metricLblFs = Math.max(9.5, Math.round(barH * 0.13));
    const cellGap = Math.max(18, Math.round(barH * 0.34));

    const rightCells: Array<{ label: string; value: string; accent: string }> = [];
    rightCells.push({
      label: meta.isAct2 ? "MACHINE DAY" : "DAY",
      value: `${meta.day} / ${meta.totalDays}`,
      accent: "#f8efe2",
    });
    if (meta.scoreText && meta.scoreText !== "—") {
      rightCells.push({
        label: "SCORE",
        value: meta.scoreText,
        accent: "#f6d58f",
      });
    }
    if (meta.isAct2 && meta.multText && meta.multText !== "—") {
      rightCells.push({
        label: "VS D100",
        value: meta.multText,
        accent: "#f39c6b",
      });
    }

    let cursorRight = rightEdge;
    ctx.textAlign = "right";
    for (let i = rightCells.length - 1; i >= 0; i--) {
      const cell = rightCells[i]!;
      ctx.font = `700 ${metricLblFs}px ${fontSans}`;
      const lw = ctx.measureText(cell.label).width;
      ctx.font = `800 ${metricValFs}px ${fontSans}`;
      const vw = ctx.measureText(cell.value).width;
      const cellW = Math.max(lw, vw);

      ctx.fillStyle = "#b5a695";
      ctx.font = `700 ${metricLblFs}px ${fontSans}`;
      ctx.fillText(cell.label, cursorRight, midY - barH * 0.17);

      ctx.fillStyle = cell.accent;
      ctx.font = `800 ${metricValFs}px ${fontSans}`;
      ctx.fillText(cell.value, cursorRight, midY + barH * 0.15);

      cursorRight -= cellW + cellGap;
    }

    // 6. Center Model Identity & Era Lockup
    const centerX = sep1X + Math.round(barH * 0.24);
    const centerMaxW = Math.max(120, cursorRight - centerX - Math.round(barH * 0.14));
    const modelFs = Math.max(15, Math.round(barH * 0.25));
    const metaFs = Math.max(10.5, Math.round(barH * 0.155));

    ctx.textAlign = "left";
    ctx.fillStyle = "#fff8ee";
    ctx.font = `760 ${modelFs}px ${fontSans}`;
    ctx.fillText(truncateText(ctx, meta.modelName, centerMaxW), centerX, midY - barH * 0.14);

    const subBits: string[] = [];
    if (meta.labName && meta.labName.toLowerCase() !== meta.modelName.toLowerCase()) subBits.push(meta.labName);
    if (meta.agents != null && meta.agents > 0) subBits.push(`${meta.agents} ${meta.agents === 1 ? "agent" : "agents"}`);
    if (meta.isAct2) {
      subBits.push(meta.llmCallsText ? `Only Policies & Signals · ${meta.llmCallsText}` : "Only Policies & Signals");
    } else {
      subBits.push("Agents Playing");
    }
    if (meta.splitCompare && meta.viewLabel) subBits.push(`Split: ${meta.viewLabel}`);

    ctx.fillStyle = meta.isAct2 ? "#f3b07e" : "#d6c8b6";
    ctx.font = `600 ${metaFs}px ${fontSans}`;
    ctx.fillText(truncateText(ctx, subBits.join(" · "), centerMaxW), centerX, midY + barH * 0.18);

    return out.toDataURL("image/png");
  } catch {
    return rawCanvasDataUrl;
  }
}
