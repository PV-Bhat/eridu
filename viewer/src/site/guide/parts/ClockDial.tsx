import { useRef } from "preact/hooks";

/**
 * Interactive Intraday Pie-Clock Dial mirroring `viewer/src/prototype/ui/intraday-clock.tsx`:
 * - Alternating Sunlit Gold (even day) and Twilight Indigo (odd day) wedges sweep clockwise from 12 o'clock.
 * - Dragging past 12 o'clock rolls into the next or previous day seamlessly.
 */
export function ClockDial({
  day,
  frac,
  onScrub,
}: {
  day: number;
  frac: number;
  onScrub: (nextDay: number, nextFrac: number) => void;
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const lastFracRef = useRef(frac);

  const isEven = day % 2 === 0;
  const underColor = isEven ? "#2b3d63" : "#e3a642";
  const sweepColor = isEven ? "#e3a642" : "#2b3d63";

  const clamped = Math.max(0.001, Math.min(0.999, frac));
  const angle = clamped * Math.PI * 2 - Math.PI / 2;
  const r = 52;
  const cx = 64;
  const cy = 64;
  const x = cx + r * Math.cos(angle);
  const y = cy + r * Math.sin(angle);
  const largeArc = clamped > 0.5 ? 1 : 0;
  const wedgePath = `M ${cx} ${cy} L ${cx} ${cy - r} A ${r} ${r} 0 ${largeArc} 1 ${x.toFixed(2)} ${y.toFixed(2)} Z`;

  const hour = Math.floor(frac * 24);
  const quarter =
    hour < 6 ? "Night" : hour < 12 ? "Dawn" : hour < 18 ? "Noon" : "Dusk";

  const handlePointer = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const dx = clientX - (rect.left + rect.width / 2);
    const dy = clientY - (rect.top + rect.height / 2);
    let theta = Math.atan2(dy, dx) + Math.PI / 2;
    if (theta < 0) theta += Math.PI * 2;
    const nextFrac = theta / (Math.PI * 2);
    const prev = lastFracRef.current;
    let nextDay = day;
    if (prev > 0.78 && nextFrac < 0.22) nextDay = Math.min(400, day + 1);
    else if (prev < 0.22 && nextFrac > 0.78) nextDay = Math.max(1, day - 1);
    lastFracRef.current = nextFrac;
    onScrub(nextDay, nextFrac);
  };

  return (
    <div class="g-dial-wrap">
      <svg
        ref={svgRef}
        class="g-dial-svg"
        viewBox="0 0 128 128"
        role="slider"
        tabIndex={0}
        aria-label="Intraday clock dial"
        aria-valuemin={0}
        aria-valuemax={23}
        aria-valuenow={hour}
        aria-valuetext={`Day ${day}, ${quarter}, ${String(hour).padStart(2, "0")}:00`}
        onPointerDown={(e) => {
          lastFracRef.current = frac;
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
          handlePointer(e.clientX, e.clientY);
        }}
        onPointerMove={(e) => {
          if (e.buttons === 1) handlePointer(e.clientX, e.clientY);
        }}
        onKeyDown={(e) => {
          const delta = e.shiftKey ? 0.25 : 1 / 24;
          if (e.key === "ArrowRight" || e.key === "ArrowUp") {
            e.preventDefault();
            let f = frac + delta;
            let d = day;
            if (f >= 1) {
              f -= 1;
              d = Math.min(400, d + 1);
            }
            onScrub(d, f);
          } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
            e.preventDefault();
            let f = frac - delta;
            let d = day;
            if (f < 0) {
              f += 1;
              d = Math.max(1, d - 1);
            }
            onScrub(d, f);
          }
        }}
      >
        <circle cx={cx} cy={cy} r={r} fill={underColor} />
        <path d={wedgePath} fill={sweepColor} />
        <line x1={cx} y1={cy} x2={x} y2={y} stroke="#f8f9f6" stroke-width="2" />
        <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(20,40,70,0.35)" stroke-width="1.5" />
        <circle cx={cx} cy={cy} r="5" fill="#f8f9f6" stroke="#142846" stroke-width="1.5" />
        <line x1={cx} y1={cy - r - 4} x2={cx} y2={cy - r + 4} stroke="#142846" stroke-width="2" />
      </svg>
      <span class="g-mono" style={{ fontSize: "13px" }}>
        Day {day} · {quarter} ({String(hour).padStart(2, "0")}:00)
      </span>
    </div>
  );
}
