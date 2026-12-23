import { ButtonLink, Card, CardHeader, PageHeader, Stat } from "@/components/ui";
import { requireAdmin } from "@/lib/auth";
import { formatDate } from "@/lib/time";
import { engagementAnalytics } from "@/server/engagement-admin";
import { pushStats } from "@/server/push";
import { Tabs365 } from "./nav";

export const metadata = { title: "TutorLink 365 · Admin" };
export const dynamic = "force-dynamic";

const n = (v: number) => v.toLocaleString("en-NG");
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "0%");

export default async function Admin365Page() {
  const viewer = await requireAdmin("engagement.manage");
  const [a, push] = await Promise.all([engagementAnalytics(), pushStats()]);
  const top = Math.max(1, ...a.byDay.map((d) => d.n));
  return (
    <>
      <PageHeader
        title="TutorLink 365"
        description="Only finished learning activities count here. Opening the app does not."
        action={
          viewer.permissions.has("challenges.manage") ? (
            <ButtonLink href="/admin/challenges/new" size="sm" variant="secondary">
              New challenge
            </ButtonLink>
          ) : undefined
        }
      />
      <Tabs365 at="" />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Stat label="Active students today" value={n(a.dau)} hint={`${pct(a.dau, a.students)} of ${n(a.students)} students`} tone="brand" />
        <Stat label="Last 7 days" value={n(a.wau)} hint={pct(a.wau, a.students)} />
        <Stat label="Last 30 days" value={n(a.mau)} hint={pct(a.mau, a.students)} />
      </div>
      <Card className="mb-6">
        <CardHeader title="Students learning each day" description="Last 30 days" />
        <div className="px-5 pb-5">
          <div className="flex h-36 items-end gap-[3px]" role="img" aria-label={`Between ${Math.min(...a.byDay.map((d) => d.n))} and ${Math.max(...a.byDay.map((d) => d.n))} students a day over the last 30 days`}>
            {a.byDay.map((d) => (
              <div key={d.day} title={`${formatDate(d.day)}: ${d.n}`} className="flex-1 rounded-t-[3px] bg-teal-500" style={{ height: `${Math.max(2, (d.n / top) * 100)}%`, opacity: d.n ? 1 : 0.25 }} />
            ))}
          </div>
          <p className="mt-2 flex justify-between text-xs text-ink-500">
            <span>{formatDate(a.byDay[0].day)}</span>
            <span>Most in a day: {n(Math.max(...a.byDay.map((d) => d.n)))}</span>
            <span>Today</span>
          </p>
        </div>
      </Card>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Challenge players today" value={n(a.playedToday)} hint={`${n(a.players30)} students in 30 days`} />
        <Stat label="Challenges finished, 30 days" value={n(a.attempts30)} />
        <Stat label="Average running streak" value={`${a.avgStreak} days`} hint={`${n(a.running)} running now`} />
        <Stat label="Reached 365 days" value={n(a.legends)} hint={pct(a.legends, a.students)} />
        <Stat label="Credits issued" value={n(a.issued)} hint={`${n(a.streakIssued)} from streaks`} />
        <Stat label="Credits redeemed" value={n(a.redeemed)} hint={pct(a.redeemed, a.issued)} />
        <Stat label="Credits held by students" value={n(a.outstanding)} hint="What could still be spent" />
        <Stat label="Pushes sent, 7 days" value={n(push.sent)} hint={`${n(push.devices)} device${push.devices === 1 ? "" : "s"} registered${push.failed ? `, ${push.failed} failed` : ""}`} />
      </div>
    </>
  );
}
