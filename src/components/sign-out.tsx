"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { signOutAction } from "@/server/auth-actions";
import { SPLASH_KEY } from "@/lib/splash-script";
import { Alert, Button } from "./ui";

const CHANNEL = "tl-signed-out";

/** Asks first, then ends the session on this device only. */
export function SignOutButton({ className, children = "Sign out" }: { className?: string; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} aria-haspopup="dialog">
        {children}
      </button>
      {open && <ConfirmSignOut onClose={() => setOpen(false)} />}
    </>
  );
}

function ConfirmSignOut({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);

  async function signOut() {
    if (busy.current) return; // a second tap never sends a second request
    busy.current = true;
    setPending(true);
    setError(null);
    let ok = false;
    try {
      ok = (await signOutAction())?.ok === true;
    } catch {
      ok = false;
    }
    if (!ok) {
      busy.current = false;
      setPending(false);
      setError("We could not sign you out. Check your connection and try again. You are still signed in.");
      return;
    }
    try {
      const splash = sessionStorage.getItem(SPLASH_KEY);
      sessionStorage.clear();
      if (splash) sessionStorage.setItem(SPLASH_KEY, splash);
      new BroadcastChannel(CHANNEL).postMessage("out");
    } catch {
      /* private mode, or an old browser: the full page load below still clears the app */
    }
    // A full page load, not a soft one, so nothing private stays in this tab's memory.
    window.location.replace("/login?out=1");
  }

  return createPortal(
    <dialog
      ref={ref}
      className="tl-dialog"
      aria-labelledby={`${id}-t`}
      aria-describedby={`${id}-d`}
      onCancel={(e) => {
        e.stopPropagation();
        if (pending) e.preventDefault();
      }}
      onClose={(e) => {
        e.stopPropagation();
        onClose();
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget && !pending) ref.current?.close();
      }}
    >
      <div className="p-6">
        <h2 id={`${id}-t`} className="text-lg font-bold text-ink-900">
          Sign out?
        </h2>
        <p id={`${id}-d`} className="mt-2 text-sm text-ink-600">
          This signs you out on this device only. Anything typed but not saved on this page is lost.
        </p>
        {error && (
          <Alert tone="danger" className="mt-4">
            {error}
          </Alert>
        )}
        <div className="mt-5 grid grid-cols-2 gap-3">
          <Button type="button" variant="outline" onClick={() => ref.current?.close()} disabled={pending}>
            Stay
          </Button>
          <Button type="button" variant="danger" onClick={signOut} loading={pending}>
            Sign out
          </Button>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}

/** Other open tabs, and pages brought back with the Back button, must not go on showing private pages. */
export function SignedInWatch() {
  useEffect(() => {
    const leave = () => window.location.replace("/login?out=1");
    let ch: BroadcastChannel | undefined;
    try {
      ch = new BroadcastChannel(CHANNEL);
      ch.onmessage = leave;
    } catch {
      /* older browser: the server still refuses the next request */
    }
    const back = (e: PageTransitionEvent) => {
      if (e.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", back);
    return () => {
      ch?.close();
      window.removeEventListener("pageshow", back);
    };
  }, []);
  return null;
}
