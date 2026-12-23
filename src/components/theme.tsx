"use client";

import { useCallback, useEffect, useSyncExternalStore, useTransition } from "react";
import { saveThemePreferenceAction } from "@/server/account-actions";
import { THEME_STORAGE_KEY as KEY } from "@/lib/theme-script";
import { cn } from "./ui";

export type ThemePref = "light" | "dark" | "system";
const EVENT = "tl-theme-change";

function readPref(): ThemePref {
  try {
    const p = localStorage.getItem(KEY);
    return p === "light" || p === "dark" ? p : "system";
  } catch {
    return "system";
  }
}

function systemDark() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function apply(pref: ThemePref, animate: boolean) {
  const root = document.documentElement;
  const dark = pref === "dark" || (pref === "system" && systemDark());
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (animate && !reduce) {
    root.classList.add("theme-transition");
    window.setTimeout(() => root.classList.remove("theme-transition"), 260);
  }
  root.classList.toggle("dark", dark);
  root.setAttribute("data-theme-pref", pref);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", dark ? "#0b1322" : "#024ea2");
}

/** Error pages are built in the browser, where the script in the page head never ran. */
export function ensureTheme() {
  if (!document.documentElement.hasAttribute("data-theme-pref")) apply(readPref(), false);
}

function store(pref: ThemePref) {
  try {
    if (pref === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, pref);
  } catch {
    /* private mode: the choice lasts for this page only */
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const onSystem = () => {
    if (readPref() === "system") apply("system", true);
    cb();
  };
  mq.addEventListener("change", onSystem);
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    mq.removeEventListener("change", onSystem);
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function useThemePref(): [ThemePref, (p: ThemePref) => void] {
  const pref = useSyncExternalStore(subscribe, readPref, () => "system" as ThemePref);
  const set = useCallback((p: ThemePref) => {
    store(p);
    apply(p, true);
  }, []);
  return [pref, set];
}

/** Keeps "System" live and applies a signed-in user's saved choice on a new device. */
export function ThemeSync({ serverPref }: { serverPref?: ThemePref | null }) {
  useEffect(() => {
    if (serverPref && serverPref !== readPref()) {
      store(serverPref);
      apply(serverPref, false);
    }
  }, [serverPref]);
  // subscribe() reacts to OS theme changes while "System" is selected.
  useSyncExternalStore(subscribe, readPref, () => "system" as ThemePref);
  return null;
}

const OPTIONS: { value: ThemePref; label: string; icon: React.ReactNode }[] = [
  {
    value: "light",
    label: "Light",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </svg>
    ),
  },
  {
    value: "dark",
    label: "Dark",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
      </svg>
    ),
  },
  {
    value: "system",
    label: "System",
    icon: (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="4" width="18" height="12" rx="2" />
        <path d="M8 20h8M12 16v4" />
      </svg>
    ),
  },
];

/**
 * Light / Dark / System segmented control. Saves locally at once (no reload) and, for a
 * signed-in user, to their account so other devices follow.
 */
export function ThemeSelector({ signedIn, compact = false, className }: { signedIn: boolean; compact?: boolean; className?: string }) {
  const [pref, setPref] = useThemePref();
  const [, startTransition] = useTransition();
  const choose = (p: ThemePref) => {
    setPref(p);
    if (signedIn) startTransition(() => void saveThemePreferenceAction(p));
  };
  return (
    <div role="radiogroup" aria-label="Appearance" className={cn("inline-flex rounded-full border border-ink-200 bg-ink-50 p-1", className)}>
      {OPTIONS.map((o) => {
        const active = pref === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={compact ? `${o.label} theme` : undefined}
            title={`${o.label} theme`}
            onClick={() => choose(o.value)}
            className={cn(
              "inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-sm font-medium transition-all duration-200",
              active ? "bg-surface text-ink-900 shadow-[var(--shadow-card)]" : "text-ink-500 hover:text-ink-900",
            )}
          >
            {o.icon}
            {!compact && <span>{o.label}</span>}
          </button>
        );
      })}
    </div>
  );
}
