import { useRef, useState } from "preact/hooks";
import type { ExplorerLensInfo } from "../facts";

export function Curtain({
  leftLens,
  rightLens,
}: {
  leftLens: ExplorerLensInfo;
  rightLens: ExplorerLensInfo;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const sliderRef = useRef<HTMLDivElement>(null);
  const rectRef = useRef<{ left: number; width: number } | null>(null);
  const splitRef = useRef(58);
  const draggingRef = useRef(false);
  const [split, setSplit] = useState(58);

  const paintSplit = (pct: number) => {
    splitRef.current = pct;
    frameRef.current?.style.setProperty("--split", `${pct}%`);
    sliderRef.current?.setAttribute("aria-valuenow", String(Math.round(pct)));
  };

  const updateFromClientX = (clientX: number) => {
    const rect = rectRef.current ?? frameRef.current?.getBoundingClientRect();
    if (!rect) return;
    const pct = ((clientX - rect.left) / Math.max(1, rect.width)) * 100;
    paintSplit(Math.max(6, Math.min(94, Math.round(pct * 10) / 10)));
  };

  return (
    <div
      ref={frameRef}
      class="g-curtain-frame"
      style={{ "--split": `${split}%` } as Record<string, string>}
      onPointerDown={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        rectRef.current = { left: rect.left, width: rect.width };
        draggingRef.current = true;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        updateFromClientX(e.clientX);
      }}
      onPointerMove={(e) => {
        if (draggingRef.current) updateFromClientX(e.clientX);
      }}
      onPointerUp={(e) => {
        draggingRef.current = false;
        rectRef.current = null;
        setSplit(splitRef.current);
        try {
          (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }}
      onPointerCancel={() => {
        draggingRef.current = false;
        rectRef.current = null;
        setSplit(splitRef.current);
      }}
    >
      <img class="g-curtain-img" src={leftLens.image} alt={`${leftLens.label} lens view`} loading="lazy" decoding="async" />
      <img
        class="g-curtain-img g-curtain-right"
        src={rightLens.image}
        alt={`${rightLens.label} lens view`}
        loading="lazy"
        decoding="async"
      />
      <span class="g-curtain-tag is-left">{leftLens.key} · {leftLens.label}</span>
      <span class="g-curtain-tag is-right">{rightLens.key} · {rightLens.label}</span>
      <div
        ref={sliderRef}
        class="g-curtain-divider"
        role="slider"
        tabIndex={0}
        aria-label="Lens comparison curtain"
        aria-valuemin={6}
        aria-valuemax={94}
        aria-valuenow={Math.round(split)}
        aria-valuetext={`${Math.round(split)}% ${leftLens.label}, ${Math.round(100 - split)}% ${rightLens.label}`}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 10 : 3;
          let next: number | null = null;
          if (e.key === "ArrowLeft") next = Math.max(6, splitRef.current - step);
          else if (e.key === "ArrowRight") next = Math.min(94, splitRef.current + step);
          else if (e.key === "Home") next = 6;
          else if (e.key === "End") next = 94;
          if (next === null) return;
          e.preventDefault();
          paintSplit(next);
          setSplit(next);
        }}
      >
        <span class="g-curtain-knob" aria-hidden="true">↔</span>
      </div>
    </div>
  );
}
