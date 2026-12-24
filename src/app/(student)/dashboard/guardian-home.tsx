import Link from "next/link";
import { Celebration } from "@/components/celebration";
import { MomentCard } from "@/components/moment";
import { Streak365Card } from "@/components/streak";
import { Badge, ButtonLink, Card, CardHeader, EmptyState, PageHeader, Stat, buttonClass } from "@/components/ui";
import { ProfileNudge } from "@/components/profile-progress";
import { VerificationCards } from "@/components/verification";
import type { CurrentUser } from "@/lib/auth";
import { formatNgn } from "@/lib/money";
import { formatDateTime, greeting, relativeDays } from "@/lib/time";
import { verificationState } from "@/server/access";
import { countStudentBookings, familySessions } from "@/server/booking-queries";
import { unreadCount } from "@/server/chat";
import { creditBalance, formatCredits } from "@/server/credits";
import { engagementSummary, pendingCelebration } from "@/server/engagement";
import { listWards, pendingGuardianInvites } from "@/server/learners";

/** The overview for a parent or guardian: their children first, their own learning last. */
export async function GuardianHome({ user }: { user: CurrentUser }) {
  const [wards, invites, sessions, counts, unread, credits, verification, engagement, party] = await Promise.all([
    listWards(user.id),
    pendingGuardianInvites(user.id),
    familySessions(user.id),
    countStudentBookings(user.id),
    unreadCount(user.id),
    creditBalance(user.id),
    verificationState(user),
    engagementSummary(user.id),
    pendingCelebration(user.id),
  ]);
  const needConsent = wards.filter((w) => !w.consented).length;
  const next = (learnerId: string) => sessions.upcoming.find((s) => s.learnerId === learnerId);
  return (
    <>
      {party && <Celebration title={party.title} days={party.days} credits={Number(party.rewardNgn)} tokens={party.tokens} icon={party.icon} tone={party.tone} />}
      <MomentCard />
      <PageHeader
        title={`${greeting()}, ${user.displayName ?? user.fullName.split(" ")[0]}`}
        description="Your children's lessons, tutors and progress."
        action={
          <Link href="/tutors" className={buttonClass("primary", "sm")}>
            Find a tutor
          </Link>
        }
      />
      <VerificationCards states={verification} only={["guardian"]} className="mb-6" />
      <ProfileNudge user={user} />
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Children and wards" value={wards.length} tone="brand" />
        <Stat label="Upcoming sessions" value={counts.upcoming} />
        <Stat label="Needs action" value={counts.needsAction + needConsent + invites.length} hint={counts.needsAction + needConsent + invites.length ? "Payments, reviews or consent" : "All clear"} />
        <Stat label="Credit balance" value={formatNgn(credits)} tone="teal" />
      </div>

      {(unread > 0 || invites.length > 0) && (
        <div className="mb-6 flex flex-wrap gap-2">
          {unread > 0 && (
            <ButtonLink href="/messages" variant="outline" size="sm">
              {unread} unread message{unread === 1 ? "" : "s"}
            </ButtonLink>
          )}
          {invites.length > 0 && (
            <ButtonLink href="/dashboard/learners" variant="outline" size="sm">
              {invites.length} guardian invitation{invites.length === 1 ? "" : "s"} to answer
            </ButtonLink>
          )}
        </div>
      )}

      <section aria-labelledby="children-h">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id="children-h" className="text-lg font-semibold text-ink-900">
            Your children
          </h2>
          <Link href="/dashboard/learners" className="text-sm font-semibold text-brand-600 hover:underline">
            Manage or add a child
          </Link>
        </div>
        {wards.length === 0 ? (
          <EmptyState title="No children added yet" description="Add a child or ward to book tutors for them and follow their sessions." action={<ButtonLink href="/dashboard/learners">Add a child</ButtonLink>} />
        ) : (
          <ul className="grid gap-4 lg:grid-cols-2">
            {wards.map((w) => {
              const n = next(w.id);
              const c = sessions.byLearner.get(w.id);
              return (
                <li key={w.id} className="tl-card p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-ink-900">{w.fullName}</p>
                      <p className="text-sm text-ink-500">{[w.levelLabel, w.age !== null ? `${w.age} years old` : null, w.schoolName].filter(Boolean).join(" · ") || "No class or school added yet"}</p>
                    </div>
                    {w.consented ? <Badge tone="success">Consent given</Badge> : <Badge tone="warning">Consent needed</Badge>}
                  </div>
                  <p className="mt-3 text-sm text-ink-700">
                    {n ? (
                      <Link href={`/dashboard/bookings/${n.id}`} className="font-semibold text-brand-600 hover:underline">
                        {n.subject} with {n.tutor}, {formatDateTime(n.startsAt)}
                      </Link>
                    ) : (
                      "No session booked."
                    )}
                  </p>
                  <p className="mt-1 text-xs text-ink-500">
                    {c?.completed ?? 0} completed · {c?.upcoming ?? 0} coming up
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    {w.consented ? (
                      <ButtonLink href="/tutors" size="sm" variant="secondary">
                        Book a tutor
                      </ButtonLink>
                    ) : (
                      <ButtonLink href="/dashboard/learners" size="sm">
                        Give consent
                      </ButtonLink>
                    )}
                    <ButtonLink href="/dashboard/learners" size="sm" variant="outline">
                      View details
                    </ButtonLink>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Card className="mt-6">
        <CardHeader title="Coming up" action={<Link href="/dashboard/bookings" className="text-sm font-semibold text-brand-600 hover:underline">All sessions</Link>} />
        {sessions.upcoming.length === 0 ? (
          <p className="px-5 pb-5 text-sm text-ink-600">No sessions booked yet.</p>
        ) : (
          <ul className="divide-y divide-ink-100">
            {sessions.upcoming.map((s) => (
              <li key={s.id}>
                <Link href={`/dashboard/bookings/${s.id}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm hover:bg-ink-50">
                  <span>
                    <span className="font-semibold text-ink-900">{s.learner ?? "You"}</span> <span className="text-ink-600">· {s.subject} with {s.tutor}</span>
                  </span>
                  <span className="text-ink-500">
                    <time dateTime={s.startsAt.toISOString()}>{formatDateTime(s.startsAt)}</time> ({relativeDays(s.startsAt)}) {s.status === "pending_payment" && <Badge tone="warning">Payment due</Badge>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <h2 className="mb-3 mt-8 text-lg font-semibold text-ink-900">Your own learning</h2>
      <Streak365Card s={engagement} credits={formatCredits(credits)} challengeHref="/dashboard/365" />
    </>
  );
}
