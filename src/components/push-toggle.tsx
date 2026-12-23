"use client";

import { useEffect, useState } from "react";
import { pushSubscribeAction, pushUnsubscribeAction } from "@/server/engagement-actions";
import { Button } from "./ui";

const toBytes = (b64: string) => Uint8Array.from(atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const b64 = (buf: ArrayBuffer | null) => (buf ? btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : "");

type State = "checking" | "unsupported" | "ios" | "blocked" | "off" | "on";

/** Turn push notifications on or off for this device. The browser's own permission question only appears after a tap. */
export function PushToggle({ publicKey, devices }: { publicKey: string; devices: number }) {
  const [state, setState] = useState<State>("checking");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return /iphone|ipad/i.test(navigator.userAgent) ? "ios" : "unsupported";
      if (Notification.permission === "denied") return "blocked";
      const reg = await navigator.serviceWorker.getRegistration();
      return (await reg?.pushManager.getSubscription()) ? "on" : "off";
    })()
      .then((s) => live && setState(s as State))
      .catch(() => live && setState("unsupported"));
    return () => {
      live = false;
    };
  }, []);

  async function on() {
    setBusy(true);
    setMsg(null);
    try {
      if ((await Notification.requestPermission()) !== "granted") return setState(Notification.permission === "denied" ? "blocked" : "off");
      await navigator.serviceWorker.register("/sw.js");
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(publicKey) });
      const r = await pushSubscribeAction({ endpoint: sub.endpoint, p256dh: b64(sub.getKey("p256dh")), auth: b64(sub.getKey("auth")), device: navigator.userAgent.slice(0, 120) });
      if (!r.ok) {
        await sub.unsubscribe();
        return setMsg(r.error);
      }
      setState("on");
    } catch {
      setMsg("This browser could not turn notifications on. Try again, or use Chrome.");
    } finally {
      setBusy(false);
    }
  }
  async function off() {
    setBusy(true);
    try {
      const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
      if (sub) {
        await pushUnsubscribeAction(sub.endpoint);
        await sub.unsubscribe();
      }
      setState("off");
    } finally {
      setBusy(false);
    }
  }

  const text: Record<State, string> = {
    checking: "Checking this device…",
    unsupported: "This browser does not support notifications.",
    ios: "On iPhone, add TutorLink-NG to your Home Screen first (Share, then Add to Home Screen), and open it from there.",
    blocked: "Notifications are blocked for this site in your browser settings.",
    off: "Get reminders, bookings and messages on this device, even when the app is closed.",
    on: "This device gets notifications.",
  };
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="font-medium text-ink-900">Push notifications</p>
        <p className="text-sm text-ink-600">{text[state]}</p>
        {state !== "on" && devices > 0 && <p className="text-xs text-ink-500">On for {devices} other device{devices > 1 ? "s" : ""}.</p>}
        {msg && (
          <p className="text-sm text-danger-600" role="alert">
            {msg}
          </p>
        )}
      </div>
      {state === "off" && (
        <Button type="button" variant="secondary" size="sm" onClick={on} loading={busy}>
          Turn on
        </Button>
      )}
      {state === "on" && (
        <Button type="button" variant="outline" size="sm" onClick={off} loading={busy}>
          Turn off
        </Button>
      )}
    </div>
  );
}
