"use client";

import { useEffect, useState } from "react";

const SPOTS = ["left-3 top-3", "right-3 top-3", "left-3 bottom-14", "right-3 bottom-14", "left-1/3 top-1/3"];

/** The buyer's name over the picture, in a new place every few seconds, so a screen recording shows whose it is. */
export function MarkedVideo({ src, label }: { src: string; label: string }) {
  const [at, setAt] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setAt((n) => (n + 1) % SPOTS.length), 9000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="relative mt-3 overflow-hidden rounded-[var(--radius-md)]">
      <video controls preload="none" controlsList="nodownload nofullscreen" disablePictureInPicture className="aspect-video w-full bg-black" src={src} />
      <span aria-hidden="true" className={`pointer-events-none absolute ${SPOTS[at]} text-xs font-medium text-white/45 [text-shadow:0_1px_2px_rgb(0_0_0/0.5)]`}>
        {label}
      </span>
    </div>
  );
}
