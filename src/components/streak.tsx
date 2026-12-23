import Link from "next/link";
import type { EngagementSummary } from "@/server/engagement";
import { BadgeArt, Icon } from "./badge-art";
import { buttonClass, cn } from "./ui";

export function StreakRing({ streak, goal, size = 132 }: { streak: number; goal: number; size?: number }) {
  const r = 54;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, goal ? streak / goal : 0));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={`Streak of ${streak} day${streak === 1 ? "" : "s"}. Next milestone at ${goal}.`}>
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="60" cy="60" r={r} fill="none" stroke="var(--color-ink-100)" strokeWidth="9" />
        <circle cx="60" cy="60" r={r} fill="none" stroke="var(--color-teal-500)" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${c * pct} ${c}`} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-3xl font-extrabold tabular-nums text-ink-900">{streak}</span>
        <span className="text-xs text-ink-500">day{streak === 1 ? "" : "s"}</span>
      </div>
    </div>
  );
}

export function ActivityStrip({ days }: { days: { day: string; kind: "active" | "protected" | null }[] }) {
  const done = days.filter((d) => d.kind === "active").length;
  return (
    <div role="img" aria-label={`${done} learning days in the last ${days.length}`}>
      <div className="grid grid-cols-7 gap-1.5 sm:grid-cols-[repeat(35,minmax(0,1fr))] sm:gap-1" aria-hidden="true">
        {days.map((d, i) => (
          <span key={d.day} title={d.day} className={cn("block h-7 rounded-[5px] sm:h-8", d.kind === "active" ? "bg-teal-500" : d.kind === "protected" ? "bg-warning-200 ring-1 ring-inset ring-warning-400" : "bg-ink-100", i === days.length - 1 && "outline outline-2 outline-offset-1 outline-brand-500")} />
        ))}
      </div>
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-500">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-teal-500" />Learned</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-warning-200 ring-1 ring-warning-400" />Protected</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-ink-100" />No activity</span>
      </p>
    </div>
  );
}

/** Dashboard card: everything about the streak at a glance, with one thing to do. */
export function Streak365Card({ s, credits, challengeHref }: { s: EngagementSummary; credits: string; challengeHref: string }) {
  return (
    <section className="tl-card mb-6 overflow-hidden" aria-labelledby="t365">
      <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center">
        <div className="flex items-center gap-5">
          <StreakRing streak={s.streak} goal={s.next?.days ?? Math.max(s.streak, 1)} size={112} />
          <div className="min-w-0 sm:hidden">
            <Head s={s} />
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="hidden sm:block">
            <Head s={s} />
          </div>
          <dl className="mt-1 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:mt-3 sm:grid-cols-4">
            <Fact label="Longest" value={`${s.longest} days`} />
            <Fact label="Learning days" value={String(s.totalDays)} />
            <Fact label="Protection" value={`${s.tokens} token${s.tokens === 1 ? "" : "s"}`} />
            <Fact label="Credits" value={credits} />
          </dl>
        </div>
        <div className="flex flex-col gap-2 sm:w-44">
          <Link href={s.doneToday ? "/dashboard/365" : challengeHref} className={buttonClass(s.doneToday ? "outline" : "secondary", "md")}>
            {s.doneToday ? "Open TutorLink 365" : "Today's Challenge"}
          </Link>
          {!s.doneToday && (
            <Link href="/dashboard/365" className="py-1 text-center text-sm font-semibold text-brand-600 hover:underline">
              Games and rewards
            </Link>
          )}
        </div>
      </div>
      {s.next && (
        <p className="flex items-center gap-2 border-t border-ink-100 bg-ink-50 px-5 py-3 text-sm text-ink-600">
          <Icon name="gift" size={18} className="shrink-0 text-teal-600" />
          <span>
            {s.next.remaining} more day{s.next.remaining === 1 ? "" : "s"} to <strong className="text-ink-900">{s.next.title}</strong>
            {Number(s.next.rewardNgn) > 0 ? ` and ${Number(s.next.rewardNgn).toLocaleString("en-NG")} credits` : ""}
          </span>
        </p>
      )}
    </section>
  );
}

function Head({ s }: { s: EngagementSummary }) {
  return (
    <>
      <p className="text-xs font-semibold uppercase tracking-wide text-teal-600">TutorLink 365</p>
      <h2 id="t365" className="text-lg font-bold text-ink-900">
        {s.doneToday ? "Done for today" : s.streak > 0 ? "Keep your streak going" : "Start your streak today"}
      </h2>
      <p className="text-sm text-ink-600">{s.doneToday ? "Come back tomorrow to add another day." : "Finish one learning activity before midnight (Lagos time)."}</p>
    </>
  );
}

export function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-ink-500">{label}</dt>
      <dd className="font-semibold text-ink-900">{value}</dd>
    </div>
  );
}

export function BadgeGrid({ badges }: { badges: { id: string; title: string; icon: string | null; tone: string | null; achievedAt: Date | null; note: string }[] }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {badges.map((b) => (
        <li key={b.id} className={cn("flex flex-col items-center gap-2 rounded-[var(--radius-lg)] border p-4 text-center", b.achievedAt ? "border-ink-200" : "border-dashed border-ink-200")}>
          <BadgeArt icon={b.icon} tone={b.tone} locked={!b.achievedAt} className={b.achievedAt ? "tl-badge-earned" : undefined} />
          <span className={cn("text-sm font-semibold", b.achievedAt ? "text-ink-900" : "text-ink-500")}>{b.title}</span>
          <span className="text-xs text-ink-500">{b.note}</span>
        </li>
      ))}
    </ul>
  );
}
