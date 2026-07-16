"use client";

import { useEffect, useState } from "react";
import { Backdrop } from "./Backdrop";

/**
 * Full-page landing artwork that stays fixed behind the content and gently
 * dims (tints toward the theme background) as the user scrolls, so the image
 * shines in the hero yet turns into a soft, translucent texture behind the
 * cards further down — no hard seam between sections.
 */
export function ScrollBackdrop() {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const vh = window.innerHeight || 1;
      // Reach full dim after ~1.1 viewport heights of scrolling.
      setProgress(Math.min(window.scrollY / (vh * 1.1), 1));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);

  // Scrim opacity: light veil in the hero -> mostly solid behind the content.
  const scrim = 0.1 + progress * 0.82;

  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-0">
      <Backdrop
        src="/brand/landing.jpg"
        imgClassName="bd-landing bg-cover bg-center"
      />
      <div
        className="absolute inset-0 transition-opacity duration-100 ease-out"
        style={{ backgroundColor: "var(--background)", opacity: scrim }}
      />
    </div>
  );
}
