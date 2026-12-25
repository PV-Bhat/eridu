import { useLayoutEffect, useRef } from "preact/hooks";

export function useReveal() {
  const root = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const targets = Array.from(el.querySelectorAll<HTMLElement>("[data-reveal]"));
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.intersectionRatio < 0.18) continue;
          entry.target.setAttribute("data-reveal", "in");
          observer.unobserve(entry.target);
        }
      },
      { root: el, threshold: 0.18 },
    );
    const finish = () => {
      observer.disconnect();
      for (const t of targets) t.setAttribute("data-reveal", "");
    };
    if (!motion.matches) {
      const bottom = el.getBoundingClientRect().bottom;
      for (const t of targets)
        if (t.getBoundingClientRect().top >= bottom) {
          t.dataset.reveal = "waiting";
          observer.observe(t);
        }
    }
    motion.addEventListener("change", finish);
    return () => {
      motion.removeEventListener("change", finish);
      finish();
    };
  }, []);
  return root;
}
