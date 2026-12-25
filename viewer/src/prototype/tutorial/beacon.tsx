import { useEffect, useRef } from "preact/hooks";
import type { GuideTarget, MountedObservatoryScene } from "../scene";

export function Beacon({
  scene,
  target,
  label,
}: {
  scene: MountedObservatoryScene;
  target: GuideTarget;
  label: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(
    () =>
      scene.trackGuide(target, (p) => {
        const el = ref.current;
        if (!el) return;
        el.hidden = !p;
        if (!p) return;
        const left = innerWidth >= 900 ? Math.min(innerWidth * 0.42, 448) : 0;
        const bottom = innerWidth < 900 ? innerHeight * 0.58 : innerHeight;
        const x = Math.min(innerWidth - 46, Math.max(left + 46, p.x)),
          y = Math.min(bottom - 24, Math.max(179, p.y));
        const edge = !p.visible || x !== p.x || y !== p.y;
        el.style.transform = "translate3d(" + x + "px," + y + "px,0)";
        el.dataset.edge = String(edge);
        el.style.setProperty("--label-shift", Math.max(88 - x, Math.min(0, innerWidth - x - 88)) + "px");
        if (edge) el.style.setProperty("--direction", Math.atan2(p.y - y, p.x - x) + "rad");
      }),
    [scene, target],
  );
  return (
    <button ref={ref} class="lesson-beacon" hidden onClick={() => scene.selectGuide(target)}>
      <span>{label}</span>
      <i aria-hidden="true" />
    </button>
  );
}
