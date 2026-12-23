"use client";

import { useEffect, useRef } from "react";
import { celebratedAction } from "@/server/engagement-actions";
import { BadgeArt } from "./badge-art";
import { Button } from "./ui";

const COLOURS = ["#024ea2", "#01a09c", "#f5b942", "#ef6f8f", "#6fa3e0"];

/** Shown once when a milestone is reached. The confetti is 28 small elements that remove themselves from view. */
export function Celebration({ title, days, credits, tokens, icon, tone }: { title: string; days: number | null; credits: number; tokens: number; icon: string | null; tone: string | null }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  const gains = [credits > 0 ? `${credits.toLocaleString("en-NG")} credits` : null, tokens > 0 ? `${tokens} protection token${tokens > 1 ? "s" : ""}` : null].filter(Boolean).join(" and ");
  return (
    <dialog ref={ref} className="tl-dialog" aria-labelledby="celebrate-title" onClose={() => void celebratedAction()}>
      <div className="relative overflow-hidden px-6 pb-6 pt-10 text-center">
        <div aria-hidden="true" className="motion-reduce:hidden">
          {Array.from({ length: 28 }, (_, i) => {
            const angle = (i / 28) * Math.PI * 2;
            const dist = 110 + ((i * 37) % 90);
            return <span key={i} className="tl-confetti" style={{ background: COLOURS[i % 5], ["--x" as string]: `${Math.round(Math.cos(angle) * dist)}px`, ["--y" as string]: `${Math.round(Math.sin(angle) * dist + 60)}px` }} />;
          })}
        </div>
        <div className="tl-badge-in inline-block">
          <BadgeArt icon={icon} tone={tone} size={104} />
        </div>
        <p className="mt-5 text-xs font-semibold uppercase tracking-wide text-teal-600">{days ? `${days} learning days in a row` : "New badge"}</p>
        <h2 id="celebrate-title" className="mt-1 text-2xl font-extrabold text-ink-900">
          {title}
        </h2>
        <p className="mt-2 text-sm text-ink-600">{gains ? `You earned ${gains}. The badge is on your achievement page.` : "The badge is on your achievement page."}</p>
        <form method="dialog" className="mt-6">
          <Button className="w-full" autoFocus>
            Carry on learning
          </Button>
        </form>
      </div>
    </dialog>
  );
}
