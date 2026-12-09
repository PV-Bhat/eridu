/**
 * Project ERiDU — Broadcast-Grade Studio Card PNG Composer & Share Summary Formatter (UI-1).
 *
 * Composites a captured 3D WebGL frame with a museum-grade Classic ERiDU lower-third
 * metadata bar (ERiDU sunburst emblem + wordmark, Model & Lab lockup, Act I / Act II
 * era badge, Day / Machine Day, live Score, and Act II ×D100 multiplier + 0 LLM Calls)
 * and formats ready-to-paste X / YouTube / educator / researcher share blurbs.
 */

export interface StudioCardRivalGap {
  label: string;
  gapText: string;
  color?: string;
}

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
  /** C4-EX-3: Live cross-lab strategic-gap comparison pills stamped onto exported PNGs & share summaries. */
  rivalGaps?: readonly StudioCardRivalGap[];
  /** C4-EX-3: Active run score curve rendered as a miniature gold/terracotta trajectory sparkline. */
  sparkline?: readonly number[];
  /** Optional index inside `sparkline` highlighting the active day. */
  sparklineActiveIdx?: number;
  permalink: string;
  emblemUrl: string;
}

function formatRivalGapInline(g: StudioCardRivalGap): string {
  const txt = g.gapText.trim();
  if (!txt) return g.label;
  return txt.endsWith("×") ? `${txt} vs ${g.label}` : `${g.label} (${txt})`;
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
  const gapItems = (meta.rivalGaps ?? []).filter((g) => g.label && g.gapText).slice(0, 3);
  const gapLine = gapItems.length > 0 ? `\nStrategic Gap: ${gapItems.map(formatRivalGapInline).join(" · ")}` : "";
  return `Project ERiDU · ${identity} — ${dayPart}${metricStr}${lensTag}${gapLine}\nExplore live in 3D: ${meta.permalink}`;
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
    const rivalGaps = (meta.rivalGaps ?? []).filter((g) => g.label && g.gapText).slice(0, 3);
    const hasGaps = rivalGaps.length > 0;
    const baseBarH = Math.max(66, Math.min(112, Math.round(h * 0.098)));
    const ribbonH = hasGaps ? Math.max(26, Math.round(baseBarH * 0.38)) : 0;
    const barH = baseBarH + ribbonH;
    const padOuter = Math.max(14, Math.round(w * 0.015));
    const vigH = barH + padOuter * 2.2;
    const vig = ctx.createLinearGradient(0, h - vigH, 0, h);
    vig.addColorStop(0, "rgba(12, 8, 6, 0)");
    vig.addColorStop(1, "rgba(12, 8, 6, 0.56)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, h - vigH, w, vigH);

    // 3. Obsidian-Basalt × Warm Gold Liquid Glass Lower-Third Card
    const cardX = padOuter;
    const cardY = h - barH - padOuter;
    const cardW = w - padOuter * 2;
    const radius = Math.max(12, Math.round(baseBarH * 0.2));
    const labHex = meta.labColor || "#d9a24b";

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, barH, radius);
    const cardGrad = ctx.createLinearGradient(cardX, cardY, cardX + cardW, cardY + barH);
    cardGrad.addColorStop(0, "rgba(22, 16, 12, 0.93)");
    cardGrad.addColorStop(0.55, "rgba(28, 21, 16, 0.90)");
    cardGrad.addColorStop(1, "rgba(20, 15, 11, 0.94)");
    ctx.fillStyle = cardGrad;
    ctx.fill();

    // Subtle specular top highlight + warm gold perimeter
    ctx.strokeStyle = "rgba(229, 183, 98, 0.44)";
    ctx.lineWidth = Math.max(1.2, h * 0.0016);
    ctx.stroke();

    // Left vertical lab accent stripe inside clipped card
    ctx.clip();
    const stripeW = Math.max(4, Math.round(baseBarH * 0.065));
    const stripeGrad = ctx.createLinearGradient(cardX, cardY, cardX, cardY + barH);
    stripeGrad.addColorStop(0, "#f6d58f");
    stripeGrad.addColorStop(0.45, labHex);
    stripeGrad.addColorStop(1, "#c85a32");
    ctx.fillStyle = stripeGrad;
    ctx.fillRect(cardX, cardY, stripeW, barH);
    ctx.restore();

    const fontSans = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    const innerPadX = Math.max(16, Math.round(baseBarH * 0.24));
    const midY = cardY + baseBarH * 0.5;

    // 4. Left Lockup: ERiDU Sunburst Emblem + ERiDU Wordmark
    const iconSize = Math.round(baseBarH * 0.56);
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

    const brandX = iconX + iconSize + Math.round(baseBarH * 0.18);
    const brandFs = Math.max(15, Math.round(baseBarH * 0.26));
    const subFs = Math.max(9.5, Math.round(baseBarH * 0.135));
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillStyle = "#f7e2b2";
    ctx.font = `800 ${brandFs}px ${fontSans}`;
    ctx.fillText("ERiDU", brandX, midY - baseBarH * 0.13);
    ctx.fillStyle = "#bdaea0";
    ctx.font = `700 ${subFs}px ${fontSans}`;
    ctx.fillText("MULTI-AGENT OBSERVATORY", brandX, midY + baseBarH * 0.18);

    const brandColEnd = brandX + Math.max(ctx.measureText("MULTI-AGENT OBSERVATORY").width, Math.round(baseBarH * 2.15));

    // Vertical hairline separator
    const sep1X = brandColEnd + Math.round(baseBarH * 0.22);
    ctx.strokeStyle = "rgba(226, 186, 144, 0.22)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(sep1X, cardY + baseBarH * 0.2);
    ctx.lineTo(sep1X, cardY + baseBarH * 0.8);
    ctx.stroke();

    // 5. Right Telemetry Cells (measured first so center model title & sparkline never collide!)
    const rightEdge = cardX + cardW - innerPadX;
    const metricValFs = Math.max(15, Math.round(baseBarH * 0.26));
    const metricLblFs = Math.max(9.5, Math.round(baseBarH * 0.13));
    const cellGap = Math.max(18, Math.round(baseBarH * 0.34));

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
      ctx.fillText(cell.label, cursorRight, midY - baseBarH * 0.17);

      ctx.fillStyle = cell.accent;
      ctx.font = `800 ${metricValFs}px ${fontSans}`;
      ctx.fillText(cell.value, cursorRight, midY + baseBarH * 0.15);

      cursorRight -= cellW + cellGap;
    }

    // 5b. C4-EX-3: Miniature Wealth Trajectory Sparkline (drawn between center lockup & telemetry when space permits)
    const centerX = sep1X + Math.round(baseBarH * 0.24);
    const rawSpark = (meta.sparkline ?? []).filter((v) => Number.isFinite(v) && v >= 0);
    const sparkW = Math.round(Math.min(138, Math.max(90, cardW * 0.11)));
    const minCenterNeeded = Math.round(baseBarH * 2.9);
    if (rawSpark.length >= 2 && cursorRight - centerX > minCenterNeeded + sparkW + cellGap) {
      const spX = cursorRight - sparkW;
      const spH = Math.round(baseBarH * 0.54);
      const spY = Math.round(midY - spH * 0.5);
      const logs = rawSpark.map((v) => Math.log10(Math.max(1, v)));
      const minL = Math.min(...logs);
      const maxL = Math.max(minL + 0.15, Math.max(...logs));
      const strokeCol = meta.isAct2 ? "#f39c6b" : "#f6d58f";
      const fillTop = meta.isAct2 ? "rgba(243, 156, 107, 0.30)" : "rgba(246, 213, 143, 0.28)";

      ctx.save();
      ctx.beginPath();
      ctx.roundRect(spX, spY, sparkW, spH, 7);
      ctx.fillStyle = "rgba(10, 7, 5, 0.42)";
      ctx.fill();
      ctx.strokeStyle = "rgba(226, 186, 144, 0.2)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.clip();

      const padX = 7;
      const padTop = 7;
      const padBot = 6;
      const innerW = sparkW - padX * 2;
      const innerH = spH - padTop - padBot;
      const pts = logs.map((lv, idx) => ({
        x: spX + padX + (idx / Math.max(1, logs.length - 1)) * innerW,
        y: spY + padTop + (1 - (lv - minL) / (maxL - minL)) * innerH,
      }));

      // Area fill
      const areaGrad = ctx.createLinearGradient(0, spY + padTop, 0, spY + spH);
      areaGrad.addColorStop(0, fillTop);
      areaGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.beginPath();
      ctx.moveTo(pts[0]!.x, spY + spH);
      for (const p of pts) ctx.lineTo(p.x, p.y);
      ctx.lineTo(pts[pts.length - 1]!.x, spY + spH);
      ctx.closePath();
      ctx.fillStyle = areaGrad;
      ctx.fill();

      // Stroke curve
      ctx.beginPath();
      pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = 2;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.stroke();

      // Active-day dot
      const actIdx =
        meta.sparklineActiveIdx != null && Number.isFinite(meta.sparklineActiveIdx)
          ? Math.max(0, Math.min(pts.length - 1, Math.round(meta.sparklineActiveIdx)))
          : pts.length - 1;
      const ap = pts[actIdx]!;
      ctx.beginPath();
      ctx.arc(ap.x, ap.y, 3.3, 0, Math.PI * 2);
      ctx.fillStyle = strokeCol;
      ctx.fill();
      ctx.strokeStyle = "#fffaf2";
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();

      cursorRight = spX - cellGap;
    }

    // 6. Center Model Identity & Era Lockup
    const centerMaxW = Math.max(120, cursorRight - centerX - Math.round(baseBarH * 0.14));
    const modelFs = Math.max(15, Math.round(baseBarH * 0.25));
    const metaFs = Math.max(10.5, Math.round(baseBarH * 0.155));

    ctx.textAlign = "left";
    ctx.fillStyle = "#fff8ee";
    ctx.font = `760 ${modelFs}px ${fontSans}`;
    ctx.fillText(truncateText(ctx, meta.modelName, centerMaxW), centerX, midY - baseBarH * 0.14);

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
    ctx.fillText(truncateText(ctx, subBits.join(" · "), centerMaxW), centerX, midY + baseBarH * 0.18);

    // 7. C4-EX-3: Bottom Strategic Gap Comparison Ribbon (when cross-lab rival comparison is active)
    if (hasGaps) {
      const divY = cardY + baseBarH;
      const ribMidY = divY + ribbonH * 0.5;
      ctx.strokeStyle = "rgba(226, 186, 144, 0.2)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cardX + stripeW + innerPadX, divY);
      ctx.lineTo(rightEdge, divY);
      ctx.stroke();

      const ribFs = Math.max(10, Math.round(ribbonH * 0.42));
      let rx = cardX + stripeW + innerPadX;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#e2b466";
      ctx.font = `800 ${Math.max(9, ribFs - 1)}px ${fontSans}`;
      const hdr = "STRATEGIC GAP";
      ctx.fillText(hdr, rx, ribMidY);
      rx += ctx.measureText(hdr).width + 12;

      const pillH = Math.max(18, Math.round(ribbonH * 0.66));
      const pillY = ribMidY - pillH * 0.5;
      const ossText = "Project ERiDU · Open-Source";
      ctx.font = `600 ${Math.max(9, ribFs - 0.5)}px ${fontSans}`;
      const ossW = ctx.measureText(ossText).width;
      const maxPillRight = rightEdge - ossW - 14;

      for (const g of rivalGaps) {
        const col = g.color || "#e2b466";
        const pillText = `${g.label}  ${g.gapText}`;
        ctx.font = `700 ${ribFs}px ${fontSans}`;
        const tw = ctx.measureText(pillText).width;
        const pw = tw + 22;
        if (rx + pw > maxPillRight) break;

        ctx.save();
        ctx.beginPath();
        ctx.roundRect(rx, pillY, pw, pillH, pillH * 0.5);
        ctx.fillStyle = "rgba(12, 8, 6, 0.64)";
        ctx.fill();
        ctx.strokeStyle = col;
        ctx.globalAlpha = 0.72;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.restore();

        ctx.beginPath();
        ctx.arc(rx + 9, ribMidY, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = col;
        ctx.fill();

        ctx.fillStyle = "#fff8ee";
        ctx.font = `700 ${ribFs}px ${fontSans}`;
        ctx.fillText(pillText, rx + 16, ribMidY);
        rx += pw + 8;
      }

      ctx.textAlign = "right";
      ctx.fillStyle = "#a89886";
      ctx.font = `600 ${Math.max(9, ribFs - 0.5)}px ${fontSans}`;
      ctx.fillText(ossText, rightEdge, ribMidY);
    }

    return out.toDataURL("image/png");
  } catch {
    return rawCanvasDataUrl;
  }
}
