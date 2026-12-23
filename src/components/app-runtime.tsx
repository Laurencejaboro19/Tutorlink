"use client";

import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef } from "react";
import { ensureTheme } from "./theme";

const depth = (p: string) => p.split("/").filter(Boolean).length;
const area = (p: string) => p.split("/")[1] ?? "";

/**
 * Page transitions and the service worker. Moving deeper slides in from the right, going back
 * slides from the left, switching workspace zooms gently, and moving sideways fades. Uses the
 * Web Animations API on transform and opacity only, so it stays on the compositor even on slow
 * phones, and does nothing when the person prefers reduced motion.
 */
export function AppRuntime() {
  const path = usePathname();
  const last = useRef<string | null>(null);

  useLayoutEffect(ensureTheme, []);

  useLayoutEffect(() => {
    const from = last.current;
    last.current = path;
    if (from === null || from === path) return;
    document.documentElement.dataset.motion = "on"; // the first-load CSS fade is no longer needed
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const main = document.getElementById("main");
    if (!main?.animate) return;
    const d = depth(path) - depth(from);
    const start = area(path) !== area(from) ? "scale(0.985)" : d > 0 ? "translateX(18px)" : d < 0 ? "translateX(-18px)" : "translateY(6px)";
    main.animate([{ opacity: 0, transform: start }, { opacity: 1, transform: "none" }], { duration: 220, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" });
  }, [path]);

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    const go = () => navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    // After the page has settled, so it never competes with the first load.
    const id = window.setTimeout(go, 3000);
    return () => window.clearTimeout(id);
  }, []);

  return null;
}
