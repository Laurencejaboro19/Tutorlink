"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";

const KEY = "tl_moment_closed";
const listeners = new Set<() => void>();
const read = () => {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
};

/** One line of news for an event that is not the main theme. Closing it is remembered on the device. */
export function MomentLine({ id, message, linkLabel, linkHref, icon }: { id: string; message: string; linkLabel: string | null; linkHref: string | null; icon: React.ReactNode }) {
  const closed = useSyncExternalStore((f) => (listeners.add(f), () => listeners.delete(f)), read, () => "");
  if (closed.includes(id)) return null;
  return (
    <div className="flex items-center justify-center gap-2 border-b border-ink-100 bg-ink-50 px-3 py-1.5 text-sm text-ink-700" role="note">
      {icon}
      <span>{message}</span>
      {linkHref && linkLabel && (
        <Link href={linkHref} className="font-semibold text-brand-600 hover:underline">
          {linkLabel}
        </Link>
      )}
      <button
        type="button"
        aria-label="Close this message"
        className="rounded p-1.5 text-ink-500 hover:text-ink-900"
        onClick={() => {
          try {
            localStorage.setItem(KEY, `${read()} ${id}`.trim().split(" ").slice(-10).join(" "));
          } catch {}
          listeners.forEach((f) => f());
        }}
      >
        ×
      </button>
    </div>
  );
}
