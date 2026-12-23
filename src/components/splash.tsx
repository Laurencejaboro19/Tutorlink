import { APP_NAME } from "@/lib/brand";
import { Motif } from "./moment-art";

/** Start-up animation: the mark fades in, settles to size and pulses once. See lib/splash-script.ts. */
export function Splash({ motif }: { motif?: string }) {
  return (
    <div id="tl-splash" aria-hidden="true">
      <div className="tl-splash-mark">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/logo-192.webp" alt="" width={156} height={112} fetchPriority="high" />
        {motif && <Motif name={motif} size={58} className="absolute -right-3 -top-4 rotate-12" />}
      </div>
      <p className="tl-splash-name">
        <span className="text-brand-600">Tutor</span>
        <span className="text-teal-500">Link</span>
        <sup>{APP_NAME.endsWith("NG") ? "NG" : ""}</sup>
      </p>
    </div>
  );
}
