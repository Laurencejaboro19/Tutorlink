import { notFound } from "next/navigation";
import { BadgeGrid, Fact } from "@/components/streak";
import { ButtonLink, EmptyState } from "@/components/ui";
import { formatDate } from "@/lib/time";
import { publicAchievements } from "@/server/engagement";

export const dynamic = "force-dynamic";
export const metadata = { title: "Learning achievements", robots: { index: false, follow: false } };

/** Badges and streak only: no photo, school, place, age or contact, whoever the learner is. */
export default async function AchieverPage({ params }: PageProps<"/achievers/[handle]">) {
  const a = await publicAchievements((await params).handle);
  if (!a) notFound();
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
      <p className="text-sm font-semibold text-teal-600">TutorLink 365</p>
      <h1 className="text-3xl font-extrabold tracking-tight text-ink-900">{a.name}</h1>
      <dl className="mt-5 grid grid-cols-3 gap-4 border-y border-ink-100 py-4 text-sm">
        <Fact label="Current streak" value={`${a.streak} days`} />
        <Fact label="Longest streak" value={`${a.longest} days`} />
        <Fact label="Learning days" value={String(a.totalDays)} />
      </dl>
      <div className="mt-8">
        {a.badges.length ? <BadgeGrid badges={a.badges.map((b) => ({ id: b.id, title: b.title, icon: b.icon, tone: b.tone, achievedAt: b.achievedAt, note: formatDate(b.achievedAt) }))} /> : <EmptyState title="First badge on the way" description="The first one comes at seven learning days in a row." />}
      </div>
      <div className="mt-10">
        <ButtonLink href="/start" variant="secondary">
          Start your own streak
        </ButtonLink>
      </div>
    </div>
  );
}
