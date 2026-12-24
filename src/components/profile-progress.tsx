import Link from "next/link";
import type { CurrentUser } from "@/lib/auth";
import { profileCompletion, type Completion } from "@/server/profile";
import { ButtonLink, Card } from "./ui";

export function ProgressBar({ percent, label }: { percent: number; label: string }) {
  return (
    <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={label} className="h-2.5 w-full overflow-hidden rounded-full bg-ink-100">
      <div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-teal-500 transition-[width] duration-500" style={{ width: `${percent}%` }} />
    </div>
  );
}

/** What is filled in and what is left. It never says "verified": that is a separate check by our team. */
export function CompletionCard({ c }: { c: Completion }) {
  const groups = [...new Set(c.steps.map((s) => s.group))];
  return (
    <Card id="progress" className="p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-semibold text-ink-900">{c.percent === 100 ? "Your profile is complete" : "Complete your profile"}</h2>
        <span className="text-lg font-bold tabular-nums text-brand-600">{c.percent}%</span>
      </div>
      <div className="mt-3">
        <ProgressBar percent={c.percent} label="Profile completion" />
      </div>
      <ul className="mt-4 grid gap-x-6 gap-y-1 sm:grid-cols-2">
        {groups.map((g) => {
          const steps = c.steps.filter((s) => s.group === g);
          const left = steps.filter((s) => !s.done);
          return (
            <li key={g} className="flex items-start gap-2.5 py-1 text-sm">
              <span aria-hidden="true" className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${left.length ? "bg-ink-100 text-ink-500" : "bg-teal-500 text-white"}`}>
                {left.length ? "–" : "✓"}
              </span>
              <span>
                <span className="font-medium text-ink-900">{g}</span>
                <span className="sr-only">{left.length ? " (not finished)" : " (done)"}</span>
                {left.map((s) => (
                  <Link key={s.label} href={s.href} className="block py-0.5 text-brand-600 hover:underline">
                    {s.label}
                  </Link>
                ))}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-xs text-ink-500">Each part saves on its own, so you can stop and come back. A complete profile is not the same as a verified one: our team checks that separately.</p>
    </Card>
  );
}

/** The reminder on each dashboard, gone once everything is filled in. */
export async function ProfileNudge({ user }: { user: CurrentUser }) {
  const c = await profileCompletion(user);
  if (c.percent === 100) return null;
  return (
    <Card className="mb-6 flex flex-wrap items-center gap-4 p-5">
      <div className="min-w-[12rem] flex-1">
        <p className="font-semibold text-ink-900">Complete your profile</p>
        <p className="mb-2 mt-0.5 text-sm text-ink-600">
          {c.percent}% done. Next: {c.missing[0].label.toLowerCase()}.
        </p>
        <ProgressBar percent={c.percent} label="Profile completion" />
      </div>
      <ButtonLink href="/profile" size="sm">
        Continue
      </ButtonLink>
    </Card>
  );
}
