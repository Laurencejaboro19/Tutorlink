import Link from "next/link";
import { HelpLinks } from "@/components/help-links";
import { PageHeader } from "@/components/ui";
import { formatNgn, ngn } from "@/lib/money";
import { getSettings } from "@/lib/settings";
import { listPlans } from "@/server/plans";

export const metadata = { title: "Help centre", description: "Short answers about accounts, bookings, payments, teaching and streaks on TutorLink-NG." };
export const dynamic = "force-dynamic";

/** Numbers come from the platform settings, so an answer is never out of step with what happens. */
export default async function HelpPage() {
  const [s, plans] = await Promise.all([getSettings(["booking.free_cancel_hours", "booking.late_cancel_refund_pct", "booking.hold_minutes", "booking.min_lead_hours", "payouts.min_amount_ngn", "engagement.protection_min_streak"]), listPlans()]);
  const topics: { title: string; items: [question: string, answer: React.ReactNode][] }[] = [
    {
      title: "Your account",
      items: [
        ["What do I need before I can book or teach?", <>An account with a confirmed email, and an approved <A href="/verify">verification</A>. Looking around is open to everyone.</>],
        ["Is a complete profile the same as being verified?", <>No. Filling in <A href="/profile">your profile</A> helps people know you. Verification is a separate check by our team.</>],
        ["My name is spelled wrong and it is already checked. What now?", <>Open <A href="/profile#personal">your profile</A> and choose Ask for a correction. Your verification stays as it is while we look.</>],
        ["I forgot my password.", <>Use <A href="/forgot-password">Forgot password</A>. The link we email works for 30 minutes.</>],
        ["Someone else may be in my account.", <>Open <A href="/settings/security">Security</A>, sign out your other devices and change your password. Then turn on two-step sign-in.</>],
        ["How do I pause or delete my account?", <>Both are in <A href="/settings/account#pause">Account settings</A>. Pausing hides you until you sign in again. Deleting shows you what you would lose first.</>],
      ],
    },
    {
      title: "Booking and paying",
      items: [
        ["How do I book a tutor?", <><A href="/tutors">Find a tutor</A>, pick a package and a time at least {s["booking.min_lead_hours"]} hours ahead, then pay. We hold the time for {s["booking.hold_minutes"]} minutes while you do.</>],
        ["When is my session certain?", "When the payment is confirmed. You get a notice, and the phone numbers of both sides appear on the booking."],
        ["What if I cancel?", `Cancel ${s["booking.free_cancel_hours"]} hours or more before the start and you get everything back. Later than that, ${s["booking.late_cancel_refund_pct"]}%. If the tutor cancels, you always get everything back.`],
        ["The session did not happen, or was not what I booked.", "Open the booking within 48 hours and choose dispute. We hold the money until our team decides."],
        ["A tutor asked me to pay outside TutorLink.", <>Please don&apos;t. We can only refund what was paid here. <A href="/safety">Report it</A> and we will look.</>],
      ],
    },
    {
      title: "Parents and guardians",
      items: [
        ["How do I add my child?", <>Open <A href="/dashboard/learners">Learners and wards</A>, add them, and give your consent. You then choose who each booking is for.</>],
        ["What does a tutor see about my child?", "The name of the child a session is for. Class, school and age stay with you and our team."],
      ],
    },
    {
      title: "Teaching",
      items: [
        ["How do I start teaching?", <>Add teaching in <A href="/settings/account#roles">Account settings</A>, send your documents, then publish a package and your free hours.</>],
        ["What does TutorLink keep from each session?", `It depends on your plan: ${plans.map((p) => `${Number(p.commissionPct)}% on ${p.name}`).join(", ")}.`],
        ["When am I paid?", <>Earnings open up after the session is complete and the time to dispute has passed. Ask for a payout of {formatNgn(ngn(s["payouts.min_amount_ngn"]))} or more on <A href="/tutor/earnings">Earnings</A>.</>],
      ],
    },
    {
      title: "TutorLink 365, credits and materials",
      items: [
        ["What keeps my streak going?", <>One real learning activity a day, such as a daily challenge or a game. Days run from midnight to midnight in Nigeria. <A href="/how-rewards-work">See the full rules</A>.</>],
        ["I missed a day.", `A protection token covers one missed day, once your streak has reached ${s["engagement.protection_min_streak"]} days.`],
        ["Can I turn credits into cash?", "No. One credit takes ₦1 off a session, a study material or a reward."],
        ["A study material will not open.", <>Report it from <A href="/library">My library</A> within 14 days of buying it. We can refund you.</>],
      ],
    },
  ];
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
      <PageHeader title="Help centre" description="Short answers first. If yours is not here, our team is one message away." />
      <div id="questions" className="scroll-mt-20 space-y-8">
        {topics.map((t) => (
          <section key={t.title} aria-label={t.title}>
            <h2 className="mb-2 text-lg font-semibold text-ink-900">{t.title}</h2>
            <div className="tl-card divide-y divide-ink-100">
              {t.items.map(([q, a]) => (
                <details key={q} className="group">
                  <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 px-5 py-3 font-medium text-ink-900 hover:bg-ink-50 [&::-webkit-details-marker]:hidden">
                    {q}
                    <span aria-hidden="true" className="text-xl text-ink-400 transition-transform group-open:rotate-45">+</span>
                  </summary>
                  <p className="px-5 pb-5 text-[15px] leading-relaxed text-ink-700">{a}</p>
                </details>
              ))}
            </div>
          </section>
        ))}
      </div>
      <h2 className="mt-10 mb-2 text-lg font-semibold text-ink-900">Still need us?</h2>
      <HelpLinks skip={["/help", "/help#questions"]} />
    </div>
  );
}

function A({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="font-semibold text-brand-600 hover:underline">
      {children}
    </Link>
  );
}
