import Link from "next/link";
import { Card, CardHeader, PageHeader, Stat, buttonClass } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { formatNgn } from "@/lib/money";
import { analyticsSummary } from "@/server/analytics";
import { TableWrap } from "../_components/table";

export const metadata = { title: "Analytics · Admin" };
export const dynamic = "force-dynamic";

const PERIODS = [7, 30, 90, 365];

export default async function AnalyticsPage({ searchParams }: PageProps<"/admin/analytics">) {
  const admin = await requireAdmin("analytics.view");
  const sp = await searchParams;
  const days = PERIODS.includes(Number(sp.days)) ? Number(sp.days) : 30;
  const a = await analyticsSummary(admin, days);
  const money = admin.permissions.has("finance.payments") || admin.permissions.has("analytics.view");
  const peak = Math.max(1, ...a.daily.map((d) => Math.max(d.users, d.bookings)));
  return (
    <>
      <PageHeader
        title="Analytics"
        description={`Counts from the live database for the last ${days} days unless a card says otherwise.`}
        action={
          <div className="flex flex-wrap gap-2">
            {PERIODS.map((p) => (
              <Link key={p} href={`/admin/analytics?days=${p}`} className={buttonClass(p === days ? "primary" : "outline", "sm")} aria-current={p === days ? "page" : undefined}>
                {p === 365 ? "1 year" : `${p} days`}
              </Link>
            ))}
            <a href={`/admin/analytics/export?days=${days}`} className={buttonClass("outline", "sm")}>
              Download CSV
            </a>
          </div>
        }
      />
      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-500">People</h2>
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Accounts" value={a.people.users} hint={`${a.people.new_users} new in this period`} />
        <Stat label="Students" value={a.people.students} />
        <Stat label="Tutors" value={a.people.tutors} hint={`${a.people.listed_tutors} listed, ${a.people.new_tutors} new`} tone="teal" />
        <Stat label="Parents & guardians" value={a.people.guardians} hint={`${a.people.wards} learners managed`} />
        <Stat label="Active today" value={a.active.dau} hint="Signed-in users, last 24 hours" />
        <Stat label="Active this week" value={a.active.wau} />
        <Stat label="Active this month" value={a.active.mau} />
        <Stat label="Premium tutors now" value={a.premium.active_premium} tone="brand" />
      </div>
      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-500">Bookings and money</h2>
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Bookings started" value={a.bookings.created} />
        <Stat label="Confirmed or completed" value={a.bookings.confirmed} hint={a.bookings.conversionPct === null ? "No bookings yet" : `${a.bookings.conversionPct}% of bookings started`} tone="success" />
        <Stat label="Completed sessions" value={a.bookings.completed} />
        <Stat label="Cancelled" value={a.bookings.cancelled} />
        {money && (
          <>
            <Stat label="Booking value" value={formatNgn(a.bookings.gmv)} hint="Confirmed and completed" />
            <Stat label="Platform commission" value={formatNgn(a.bookings.commission)} tone="teal" />
            <Stat label="Payments collected" value={formatNgn(a.payments.collected)} hint={`${a.payments.successful} successful, ${a.payments.failed} failed`} />
            <Stat label="From subscriptions" value={formatNgn(a.payments.subscriptions)} />
          </>
        )}
      </div>
      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-500">Trust and engagement</h2>
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="ID checks submitted" value={a.verification.submitted} hint={`${a.verification.verified} approved, ${a.verification.rejected} rejected`} />
        <Stat label="ID checks waiting" value={a.verification.open} hint={a.verification.oldest_open_hours ? `Oldest ${Math.round(Number(a.verification.oldest_open_hours))} h` : "None waiting"} tone={a.verification.open ? "warning" : undefined} />
        <Stat label="Chat messages (7 days)" value={a.chat.messages7d} hint={`${a.chat.conversations} conversations in total`} />
        <Stat label="Price offers (7 days)" value={a.chat.offers7d} hint={`${a.chat.accepted7d} accepted`} />
        <Stat label="Open support requests" value={a.support.open} hint={`${a.support.resolved7d} resolved in 7 days`} />
        <Stat label="Median time to resolve" value={a.support.medianHoursToResolve === null ? "—" : `${Math.round(Number(a.support.medianHoursToResolve))} h`} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Sign-ups and bookings per day" description={`Last ${a.daily.length} days`} />
          <div className="px-5 pb-5">
            <div className="flex h-40 items-end gap-[2px]" role="img" aria-label="Daily sign-ups and bookings; exact numbers are in the CSV download">
              {a.daily.map((d) => (
                <div key={d.day} className="flex flex-1 items-end gap-px" title={`${d.day}: ${d.users} sign-ups, ${d.bookings} bookings`}>
                  <span className="w-1/2 rounded-t bg-brand-500" style={{ height: `${(d.users / peak) * 100}%` }} />
                  <span className="w-1/2 rounded-t bg-teal-500" style={{ height: `${(d.bookings / peak) * 100}%` }} />
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-ink-500">
              <span className="mr-1 inline-block h-2 w-2 rounded-full bg-brand-500" aria-hidden="true" />
              Sign-ups
              <span className="ml-3 mr-1 inline-block h-2 w-2 rounded-full bg-teal-500" aria-hidden="true" />
              Bookings
            </p>
          </div>
        </Card>
        <Card>
          <CardHeader title="Most popular courses" description="By confirmed bookings, then tutors" />
          <TableWrap>
            <thead>
              <tr>
                <th>Course</th>
                <th>Tutors</th>
                <th>Bookings</th>
              </tr>
            </thead>
            <tbody>
              {a.courses.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td>{c.tutors}</td>
                  <td>{c.bookings}</td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        </Card>
      </div>
    </>
  );
}
