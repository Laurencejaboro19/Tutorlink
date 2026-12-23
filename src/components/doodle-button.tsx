"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type { Interaction } from "@/lib/moments";
import { buttonClass, cn } from "./ui";

/** An interactive doodle: tap the drawing for a fact, one quiz question, or today's challenge. */
export function DoodleButton({ interaction, name, children }: { interaction: Interaction; name: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [picked, setPicked] = useState<number | null>(null);
  if (interaction.type === "none") return <span className="tl-doodle">{children}</span>;
  if (interaction.type === "challenge")
    return (
      <Link href="/dashboard/365" className="tl-doodle" aria-label={`${name}: open today's challenge`}>
        {children}
      </Link>
    );
  return (
    <>
      <button type="button" className="tl-doodle cursor-pointer" aria-label={interaction.type === "fact" ? `${name}: read a fact` : `${name}: try a question`} onClick={() => { setPicked(null); ref.current?.showModal(); }}>
        {children}
      </button>
      <dialog ref={ref} className="tl-dialog" onClick={(e) => e.target === ref.current && ref.current?.close()}>
        <div className="p-6">
          {interaction.type === "fact" ? (
            <>
              <h2 className="text-xl font-bold">{interaction.title}</h2>
              <p className="mt-2 text-ink-700">{interaction.text}</p>
            </>
          ) : (
            <>
              <h2 className="text-lg font-bold">{interaction.question}</h2>
              <div className="mt-4 grid gap-2">
                {interaction.options.map((o, i) => (
                  <button key={o} type="button" disabled={picked !== null} onClick={() => setPicked(i)} className={cn("min-h-11 rounded-[var(--radius-md)] border px-4 py-2 text-left font-medium", picked === null ? "border-ink-200 hover:bg-ink-50" : i === interaction.answer ? "border-success-600 bg-success-100 text-success-600" : i === picked ? "border-danger-600 bg-danger-100 text-danger-600" : "border-ink-100 text-ink-500")}>
                    {o}
                  </button>
                ))}
              </div>
              {picked !== null && (
                <p className="mt-4 text-sm text-ink-700" role="status">
                  <strong>{picked === interaction.answer ? "Right! " : `It is ${interaction.options[interaction.answer]}. `}</strong>
                  {interaction.explanation}
                </p>
              )}
            </>
          )}
          <div className="mt-6 flex flex-wrap gap-2">
            <Link href="/challenges" className={buttonClass("secondary", "sm")}>
              Try today&apos;s challenge
            </Link>
            <button type="button" className={buttonClass("outline", "sm")} onClick={() => ref.current?.close()}>
              Close
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
