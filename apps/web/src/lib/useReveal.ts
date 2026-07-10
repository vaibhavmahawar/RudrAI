import { useEffect } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

/**
 * Scroll-reveal powered by GSAP ScrollTrigger. Any element with a `data-reveal`
 * attribute fades/slides in when it enters the viewport. An optional
 * `--reveal-delay` CSS var (e.g. "80ms") staggers siblings. Pass changing data as
 * `deps` so nodes rendered after fetches get animated too.
 */
export function useReveal(deps: readonly unknown[] = []): void {
  useEffect(() => {
    const nodes = gsap.utils.toArray<HTMLElement>("[data-reveal]:not(.is-in)");
    if (nodes.length === 0) return;

    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      nodes.forEach((n) => n.classList.add("is-in"));
      return;
    }

    const tweens = nodes.map((node) => {
      const raw = node.style.getPropertyValue("--reveal-delay").trim();
      const delay = raw ? parseFloat(raw) / 1000 : 0;
      return gsap.fromTo(
        node,
        { autoAlpha: 0, y: 22 },
        {
          autoAlpha: 1,
          y: 0,
          duration: 0.7,
          delay,
          ease: "power3.out",
          // Mark visible immediately, then drop inline styles at the end so CSS
          // :hover transforms keep working after the reveal completes.
          onStart: () => node.classList.add("is-in"),
          onComplete: () => gsap.set(node, { clearProps: "transform,opacity,visibility" }),
          scrollTrigger: { trigger: node, start: "top 92%", once: true },
        },
      );
    });

    ScrollTrigger.refresh();
    return () => {
      // On dependency changes / unmount, tear tweens down WITHOUT freezing.
      // A tween that already started is snapped to its visible end state; one
      // that hasn't started yet is left hidden so the next run can re-arm it
      // (preserving the on-scroll animation for below-the-fold content).
      tweens.forEach((t) => {
        const started = t.progress() > 0;
        const targets = t.targets() as HTMLElement[];
        t.scrollTrigger?.kill();
        t.kill();
        if (started) {
          targets.forEach((el) => {
            el.classList.add("is-in");
            gsap.set(el, { clearProps: "transform,opacity,visibility" });
          });
        }
      });
    };
  }, deps);
}
